// Adrian's Office — "Consola": runs allowlisted stratis-* skills with `claude -p` (stream-json) and relays the
// conversation to the page over Server-Sent Events. Local only; every /api/console/* call needs the startup token.
// Transcripts live only in memory. Only thread metadata (skill, arg, session id, status, times) is persisted so a
// thread can be resumed after a restart.
import fs from 'node:fs';
import path from 'node:path';
import crypto from 'node:crypto';
import { spawn, execFile } from 'node:child_process';
import { KAREN, firstPrompt, replyPrompt } from './myday/karen.mjs';

// Runnable skills (fixed allowlist) and the character that runs each one.
export const RUNNABLE = {
  'stratis-sprint': 'sprint',
  'stratis-spec': 'specwriter',
  'stratis-generate-task': 'taskwriter',
  'stratis-spec-impl': 'implementer',
  'stratis-ecosystem-impact': 'ecosystem',
  'stratis-qa-matrix': 'qamatrix',
  'stratis-qa-automate': 'qaauto',
  'stratis-log-hours': 'hours',
  'stratis-triage': 'triage',
};
// Personas: conversations that are not a skill. The server builds their prompt (context included) and they run
// with their own read-only tool list and system prompt.
export const PERSONAS = { karen: { ...KAREN, firstPrompt, replyPrompt } };
const MAX_RUNNING = 3;
const TURN_TIMEOUT_MS = 30 * 60000;
const MAX_TRANSCRIPT = 2000;

function findClaude() {
  if (process.env.CLAUDE_BIN && fs.existsSync(process.env.CLAUDE_BIN)) return process.env.CLAUDE_BIN;
  const npmExe = path.join(process.env.APPDATA || '', 'npm', 'node_modules', '@anthropic-ai', 'claude-code', 'bin', 'claude.exe');
  if (fs.existsSync(npmExe)) return npmExe;
  for (const dir of String(process.env.PATH || '').split(path.delimiter)) {
    for (const n of ['claude.exe', 'claude']) { const p = path.join(dir, n); try { if (fs.statSync(p).isFile()) return p; } catch { /* next */ } }
  }
  return null;
}

// Splits a comma list at top level (commas inside parentheses stay).
function splitTop(s) {
  const out = []; let depth = 0, cur = '';
  for (const ch of s) {
    if (ch === '(') depth++; if (ch === ')') depth = Math.max(0, depth - 1);
    if (ch === ',' && depth === 0) { if (cur.trim()) out.push(cur.trim()); cur = ''; } else cur += ch;
  }
  if (cur.trim()) out.push(cur.trim());
  return out;
}
function readSkillMeta(root, skill) {
  const text = (() => { try { return fs.readFileSync(path.join(root, '.claude', 'skills', skill, 'SKILL.md'), 'utf8'); } catch { return ''; } })();
  const m = /^---\r?\n([\s\S]*?)\r?\n---/.exec(text); const fm = m ? m[1] : '';
  const lines = fm.split(/\r?\n/);
  let tools = [], hint = '';
  for (let i = 0; i < lines.length; i++) {
    const l = lines[i];
    const a = /^allowed-tools:\s*(.*)$/.exec(l);
    if (a) {
      if (a[1].trim()) tools = splitTop(a[1]);
      else { for (let j = i + 1; j < lines.length && /^\s+-\s+/.test(lines[j]); j++) tools.push(lines[j].replace(/^\s+-\s+/, '').trim()); }
    }
    const h = /^argument-hint:\s*(.*)$/.exec(l);
    if (h) hint = h[1].trim().replace(/^['"]|['"]$/g, '');
  }
  tools = [...new Set([...tools.map((t) => t.replace(/^['"]|['"]$/g, '')), 'Agent', 'ToolSearch'])];
  return { tools, hint };
}

const short = (s, n) => String(s || '').slice(0, n);
function clean(s) {
  return String(s || '')
    .replace(/https?:\/\/\S+/g, '[enlace]')
    .replace(/[\w.+-]+@[\w-]+\.[\w.]+/g, '[correo]')
    .replace(/[A-Za-z]:\\[^\s'"]*/g, '[ruta]')
    .replace(/[^\w .\-/:#*[\]]/g, '')
    .slice(0, 40);
}
const base = (p) => clean(String(p || '').split(/[\\/]/).pop());
// Compact, sanitized description of a tool call: never the raw input.
function toolChip(name, input) {
  input = input || {};
  if (name === 'Read') return { label: 'Leyendo', target: base(input.file_path) };
  if (name === 'Glob') return { label: 'Buscando archivos', target: clean(input.pattern) };
  if (name === 'Grep') return { label: 'Buscando en el código', target: '' };
  if (name === 'Write') return { label: 'Escribiendo', target: base(input.file_path) };
  if (name === 'Edit' || name === 'MultiEdit') return { label: 'Editando', target: base(input.file_path) };
  if (name === 'Bash' || name === 'PowerShell') {
    const words = String(input.command || '').trim().split(/\s+/);
    const first = clean(words[0]); const second = /^[a-z][\w-]{0,20}$/.test(words[1] || '') ? ' ' + words[1] : '';
    return { label: 'Comando', target: first + second };
  }
  if (name === 'Agent' || name === 'Task') return { label: 'Subagente', target: clean(input.subagent_type || 'general-purpose') };
  if (name === 'Skill') return { label: 'Skill', target: clean(input.skill) };
  if (name === 'ToolSearch') return { label: 'Cargando herramientas', target: '' };
  if (name === 'TodoWrite') return { label: 'Actualizando la lista de pasos', target: '' };
  if (name.startsWith('mcp__atlassian__')) { const op = name.slice(16); return { label: /confluence/i.test(op) ? 'Confluence' : 'Jira', target: clean(op) }; }
  if (name.startsWith('mcp__')) { const parts = name.split('__'); return { label: clean(parts[1] || 'MCP'), target: clean(parts.slice(2).join(' ')) }; }
  return { label: clean(name), target: '' };
}
// Does the text end with numbered options or a question?
function asksUser(text) {
  const t = String(text || '').trim();
  if (!t) return false;
  const tail = t.split(/\r?\n/).filter((l) => l.trim()).slice(-8);
  return tail.filter((l) => /^\s*\d+[.)]\s+\S/.test(l)).length >= 2 || /\?\s*\**\s*$/.test(t);
}

export function createConsole({ root, port, stateDir }) {
  const token = crypto.randomBytes(32).toString('hex');
  const claudeBin = findClaude();
  const metaFile = path.join(stateDir, 'console-threads.json');
  const threads = new Map();
  const skills = Object.fromEntries(Object.keys(RUNNABLE).map((s) => [s, readSkillMeta(root, s)]));

  // Restore thread metadata (no transcript) from the last run.
  try {
    const saved = JSON.parse(fs.readFileSync(metaFile, 'utf8'));
    for (const m of saved.threads || []) {
      if (!RUNNABLE[m.skill] && !PERSONAS[m.skill]) continue;
      threads.set(m.id, { ...m, status: m.status === 'thinking' ? 'error' : m.status, note: m.status === 'thinking' ? 'interrumpido al reiniciar el servidor' : m.note || null, transcript: [{ type: 'note', text: 'Historial no disponible tras reiniciar el servidor. Puedes seguir la conversación.' }], subs: new Set(), proc: null, lastText: '' });
    }
  } catch { /* no saved threads */ }
  function persist() {
    try {
      fs.mkdirSync(stateDir, { recursive: true });
      const list = [...threads.values()].slice(-50).map((t) => ({ id: t.id, skill: t.skill, char: t.char, arg: t.arg, sessionId: t.sessionId, status: t.status, created: t.created, updated: t.updated, note: t.note || null }));
      fs.writeFileSync(metaFile, JSON.stringify({ threads: list }, null, 1));
    } catch { /* best effort */ }
  }
  const pub = (t) => ({ id: t.id, skill: t.skill, char: t.char, arg: t.arg, status: t.status, created: t.created, updated: t.updated, note: t.note || null, turns: t.turns || 0, cost: t.cost || 0, running: !!t.proc, resumable: !!t.sessionId });
  function emit(t, ev) {
    t.transcript.push(ev); if (t.transcript.length > MAX_TRANSCRIPT) t.transcript.splice(0, t.transcript.length - MAX_TRANSCRIPT);
    const line = `data: ${JSON.stringify(ev)}\n\n`;
    for (const res of t.subs) { try { res.write(line); } catch { /* closed */ } }
  }
  function setStatus(t, status, note) {
    t.status = status; t.note = note || null; t.updated = new Date().toISOString();
    emit(t, { type: 'status', status, note: t.note }); persist();
  }

  function runTurn(t, prompt, resume) {
    if (!claudeBin) { setStatus(t, 'error', 'no se encontró el CLI de claude'); return; }
    const persona = PERSONAS[t.skill];
    const meta = persona || skills[t.skill];
    const args = ['-p', prompt.startsWith('-') ? ' ' + prompt : prompt, '--output-format', 'stream-json', '--verbose',
      '--permission-mode', 'dontAsk', '--max-turns', persona ? '40' : '80'];
    if (resume) args.push('--resume', resume);
    if (persona) args.push('--tools', persona.builtins, '--append-system-prompt', persona.systemPrompt());
    args.push('--allowedTools', ...meta.tools);
    const child = spawn(claudeBin, args, { cwd: root, env: { ...process.env }, stdio: ['ignore', 'pipe', 'pipe'], windowsHide: true });
    t.proc = child; t.gotResult = false; t.lastText = '';
    setStatus(t, 'thinking');
    let buf = '', errTail = '';
    const timer = setTimeout(() => kill(t, 'tiempo agotado'), TURN_TIMEOUT_MS);
    child.stdout.setEncoding('utf8');
    child.stdout.on('data', (chunk) => {
      buf += chunk; let i;
      while ((i = buf.indexOf('\n')) >= 0) { const line = buf.slice(0, i).trim(); buf = buf.slice(i + 1); if (line) onLine(t, line); }
    });
    child.stderr.setEncoding('utf8');
    child.stderr.on('data', (c) => { errTail = (errTail + c).slice(-600); });
    child.on('error', () => { clearTimeout(timer); t.proc = null; setStatus(t, 'error', 'no se pudo iniciar claude'); });
    child.on('close', (code) => {
      clearTimeout(timer);
      if (buf.trim()) onLine(t, buf.trim());
      t.proc = null;
      if (t.cancelled) { t.cancelled = false; setStatus(t, 'cancelled'); return; }
      if (!t.gotResult) {
        const why = /login|auth|401/i.test(errTail) ? 'la sesión de Claude expiró; inicia sesión en Claude Code' : `claude terminó sin resultado (código ${code})`;
        setStatus(t, 'error', why);
      }
    });
  }
  function onLine(t, line) {
    let o; try { o = JSON.parse(line); } catch { return; }
    if (o.type === 'system' && o.subtype === 'init') {
      if (o.session_id) { t.sessionId = o.session_id; persist(); }
      emit(t, { type: 'init' });
    } else if (o.type === 'assistant' && o.message && Array.isArray(o.message.content)) {
      for (const part of o.message.content) {
        if (part.type === 'text' && part.text && part.text.trim()) { t.lastText = part.text; emit(t, { type: 'text', text: part.text }); }
        if (part.type === 'tool_use') emit(t, { type: 'tool', ...toolChip(part.name, part.input) });
      }
    } else if (o.type === 'result') {
      t.gotResult = true;
      t.turns = (t.turns || 0) + (o.num_turns || 0); t.cost = Math.round(((t.cost || 0) + (o.total_cost_usd || 0)) * 100) / 100;
      const lastText = t.lastText || (typeof o.result === 'string' ? o.result : '');
      emit(t, { type: 'result', turns: o.num_turns || 0, cost: o.total_cost_usd ? Math.round(o.total_cost_usd * 100) / 100 : 0, error: o.is_error ? short(o.subtype, 40) : null });
      if (o.is_error) setStatus(t, 'error', o.subtype === 'error_max_turns' ? 'llegó al límite de 80 pasos; responde para continuar' : 'la ejecución terminó con error');
      else setStatus(t, asksUser(lastText) ? 'waiting' : 'done');
    }
  }
  function kill(t, why) {
    if (!t.proc) return;
    t.cancelled = true; if (why) t.note = why;
    const pid = t.proc.pid;
    if (process.platform === 'win32') execFile('taskkill', ['/PID', String(pid), '/T', '/F'], { windowsHide: true }, () => {});
    else { try { process.kill(pid, 'SIGTERM'); } catch { /* gone */ } }
  }

  // ---------------------------------------------------------------- HTTP
  const json = (res, code, obj) => { res.writeHead(code, { 'Content-Type': 'application/json; charset=utf-8', 'Cache-Control': 'no-store' }); res.end(JSON.stringify(obj)); };
  function readBody(req) {
    return new Promise((resolve, reject) => {
      let size = 0; const chunks = [];
      req.on('data', (c) => { size += c.length; if (size > 32 * 1024) { reject(new Error('too big')); req.destroy(); } else chunks.push(c); });
      req.on('end', () => { try { resolve(JSON.parse(Buffer.concat(chunks).toString('utf8') || '{}')); } catch { reject(new Error('bad json')); } });
      req.on('error', reject);
    });
  }
  function authorized(req) {
    const got = String(req.headers['x-office-token'] || '');
    return got.length === token.length && crypto.timingSafeEqual(Buffer.from(got), Buffer.from(token));
  }
  const running = () => [...threads.values()].filter((t) => t.proc).length;
  const CTRL = /[\u0000-\u0008\u000b-\u001f\u007f]/;

  async function handle(req, res, url) {
    if (!url.pathname.startsWith('/api/console/')) return false;
    if (!authorized(req)) { json(res, 403, { error: 'Falta el token de la consola. Abre la URL que imprimió el servidor.' }); return true; }
    const route = url.pathname.slice('/api/console/'.length);
    try {
      if (req.method === 'GET' && route === 'skills') {
        json(res, 200, { available: !!claudeBin, skills: [
          ...Object.entries(RUNNABLE).map(([skill, char]) => ({ skill, char, hint: skills[skill].hint })),
          ...Object.entries(PERSONAS).map(([skill, p]) => ({ skill, char: p.char, hint: p.hint, persona: true })),
        ] });
      } else if (req.method === 'GET' && route === 'threads') {
        json(res, 200, { threads: [...threads.values()].map(pub).sort((a, b) => b.updated.localeCompare(a.updated)) });
      } else if (req.method === 'POST' && route === 'start') {
        const b = await readBody(req);
        const skill = String(b.skill || ''); const arg = String(b.arg == null ? '' : b.arg);
        const persona = PERSONAS[skill];
        if (!RUNNABLE[skill] && !persona) return json(res, 400, { error: 'Skill no permitida.' }), true;
        if (arg.length > 500 || /[\r\n]/.test(arg) || CTRL.test(arg)) return json(res, 400, { error: 'El argumento debe ser una sola línea de hasta 500 caracteres.' }), true;
        if (running() >= MAX_RUNNING) return json(res, 429, { error: `Ya hay ${MAX_RUNNING} conversaciones trabajando. Espera a que una termine.` }), true;
        const now = new Date().toISOString();
        const t = { id: crypto.randomBytes(4).toString('hex'), skill, char: persona ? persona.char : RUNNABLE[skill], arg: arg.trim(), sessionId: null, status: 'thinking', created: now, updated: now, transcript: [], subs: new Set(), proc: null, lastText: '' };
        threads.set(t.id, t);
        if (persona) {
          emit(t, { type: 'user', text: t.arg || '¿Cómo organizo mi día?' });
          setStatus(t, 'thinking', 'reuniendo tu agenda y tu actividad');
          json(res, 200, { thread: pub(t) });
          persona.firstPrompt(t.arg, t).then((p) => runTurn(t, p, null)).catch(() => setStatus(t, 'error', 'no se pudo armar el contexto'));
          return true;
        }
        emit(t, { type: 'user', text: `/${skill}${t.arg ? ' ' + t.arg : ''}` });
        runTurn(t, `/${skill}${t.arg ? ' ' + t.arg : ''}`, null);
        json(res, 200, { thread: pub(t) });
      } else if (req.method === 'POST' && route === 'reply') {
        const b = await readBody(req); const t = threads.get(String(b.thread || ''));
        const text = String(b.text || '').trim();
        if (!t) return json(res, 404, { error: 'No existe esa conversación.' }), true;
        if (!text || text.length > 4000 || CTRL.test(text)) return json(res, 400, { error: 'La respuesta debe tener entre 1 y 4000 caracteres.' }), true;
        if (t.proc) return json(res, 409, { error: 'Espera a que termine el turno actual.' }), true;
        if (!t.sessionId) return json(res, 409, { error: 'La conversación no tiene sesión para continuar.' }), true;
        if (running() >= MAX_RUNNING) return json(res, 429, { error: `Ya hay ${MAX_RUNNING} conversaciones trabajando.` }), true;
        emit(t, { type: 'user', text });
        if (PERSONAS[t.skill]) {
          json(res, 200, { thread: pub(t) });
          PERSONAS[t.skill].replyPrompt(text, t).catch(() => text).then((p) => runTurn(t, p, t.sessionId));
          return true;
        }
        runTurn(t, text, t.sessionId);
        json(res, 200, { thread: pub(t) });
      } else if (req.method === 'POST' && route === 'cancel') {
        const b = await readBody(req); const t = threads.get(String(b.thread || ''));
        if (!t) return json(res, 404, { error: 'No existe esa conversación.' }), true;
        if (t.proc) kill(t, null); else setStatus(t, 'cancelled');
        json(res, 200, { ok: true });
      } else if (req.method === 'POST' && route === 'close') {
        // Ends a finished/waiting conversation without calling Claude (the user has nothing left to answer).
        const b = await readBody(req); const t = threads.get(String(b.thread || ''));
        if (!t) return json(res, 404, { error: 'No existe esa conversación.' }), true;
        if (t.proc) return json(res, 409, { error: 'Está trabajando; usa Cancelar.' }), true;
        setStatus(t, 'done', 'cerrada por ti');
        json(res, 200, { ok: true });
      } else if (req.method === 'GET' && route === 'stream') {
        const t = threads.get(String(url.searchParams.get('thread') || ''));
        if (!t) return json(res, 404, { error: 'No existe esa conversación.' }), true;
        res.writeHead(200, { 'Content-Type': 'text/event-stream; charset=utf-8', 'Cache-Control': 'no-store', Connection: 'keep-alive', 'X-Accel-Buffering': 'no' });
        res.write(`data: ${JSON.stringify({ type: 'hello', thread: pub(t) })}\n\n`);
        for (const ev of t.transcript) res.write(`data: ${JSON.stringify(ev)}\n\n`);
        t.subs.add(res);
        const hb = setInterval(() => { try { res.write(': ping\n\n'); } catch { /* closed */ } }, 20000);
        req.on('close', () => { clearInterval(hb); t.subs.delete(res); });
      } else json(res, 404, { error: 'Ruta desconocida.' });
    } catch (e) {
      json(res, 400, { error: 'Solicitud inválida.' });
    }
    return true;
  }

  function shutdown() { for (const t of threads.values()) if (t.proc) kill(t, 'servidor detenido'); }
  return { token, handle, shutdown, claudeBin, authorized, readBody };
}
