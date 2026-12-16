// Sessions: conversations with Claude started (or continued) from the app, one `claude -p` per turn with the
// person's own Claude Code login. Each mode decides the first prompt, the tools, the model and the effort. Every
// message is stored as it arrives and pushed to the page over SSE, so a session survives a restart and can be
// read by the team later.
import fs from 'node:fs';
import crypto from 'node:crypto';
import { spawn, execFile, type ChildProcess } from 'node:child_process';
import type { MessageRole, SessionInfo, SessionMessage, SessionMode, StartSession } from '@office/core';
import { asksUser, keysIn, toolChip } from '@office/core';
import { json, type Req, type Res } from '../util.ts';
import type { Store } from './store.ts';

const TURN_TIMEOUT_MS = 30 * 60_000;
const MAX_TEXT = 8000;
const CTRL = /[\u0000-\u0008\u000b\u000c\u000e-\u001f\u007f]/;

/** Read-only tools for ideas and questions: the code, Jira and Confluence, never an edit. */
export const READ_ONLY = [
  'Read', 'Grep', 'Glob', 'Agent', 'ToolSearch', 'WebSearch',
  'mcp__atlassian__getJiraIssue', 'mcp__atlassian__searchJiraIssuesUsingJql', 'mcp__atlassian__getConfluenceContent',
  'mcp__atlassian__searchConfluence', 'mcp__atlassian__search',
];

const SYSTEM: Record<SessionMode, string> = {
  idea: 'Estás en el modo Idea de Agent Office. Ayuda a explorar la idea con el código y el contexto del workspace: qué resolvería, qué tocaría y qué preguntas quedan. Solo lees; no cambias nada. No tienes terminal: busca con Glob y Grep y lee con Read. Si la idea vale la pena, propón convertirla en ticket (el usuario lo hará con el modo Ticket). Responde en español.',
  pregunta: 'Estás en el modo Pregunta de Agent Office. Responde con evidencia del código y del contexto del workspace, citando archivos. Solo lees; no cambias nada. No tienes terminal: busca con Glob y Grep y lee con Read. Responde en español.',
  ticket: 'Estás en Agent Office: el usuario te habla desde una página web, no desde la terminal. Cuando necesites que elija, da opciones numeradas (1., 2., …) para que aparezcan como botones.',
  spec: 'Estás en Agent Office: el usuario te habla desde una página web, no desde la terminal. Cuando necesites que elija, da opciones numeradas (1., 2., …) para que aparezcan como botones.',
};

export interface TurnPlan { prompt: string; tools: string[]; model: string; effort: string; system: string; title: string; key: string | null }

/** The first turn of a session: the prompt (a skill for tickets and specs), tools, model, effort and title. */
export function firstTurn(req: StartSession, skillTools: (skill: string) => string[]): TurnPlan {
  const text = req.text.trim();
  const key = keysIn(text)[0] || null;
  const line = text.split('\n')[0].slice(0, 140);
  if (req.mode === 'ticket') {
    const rest = key ? text.replace(key, '').trim() : '';
    const skill = key ? 'stratis-sprint' : 'stratis-generate-task';
    return { prompt: key ? `/stratis-sprint ${key}${rest ? ' ' + rest : ''}` : `/stratis-generate-task ${text}`, tools: skillTools(skill),
      model: req.model || 'opus', effort: 'high', system: SYSTEM.ticket, title: key ? `${key} · ${rest.slice(0, 70) || 'ticket'}` : line, key };
  }
  if (req.mode === 'spec') {
    return { prompt: `/stratis-spec ${text}`, tools: skillTools('stratis-spec'), model: req.model || 'opus', effort: 'high', system: SYSTEM.spec, title: line, key };
  }
  return { prompt: text, tools: READ_ONLY, model: req.model || 'sonnet', effort: 'medium', system: SYSTEM[req.mode], title: line, key };
}

/** Tools when continuing a session (also an imported one): the mode's skill tools, or read-only. */
export function toolsFor(mode: SessionMode, skillTools: (skill: string) => string[]): string[] {
  if (mode === 'spec') return skillTools('stratis-spec');
  if (mode === 'ticket') return [...new Set([...skillTools('stratis-sprint'), ...skillTools('stratis-spec')])];
  return READ_ONLY;
}

export function validText(t: unknown): string | null {
  const s = String(t ?? '').trim();
  if (!s || s.length > MAX_TEXT || CTRL.test(s)) return null;
  return s;
}

export interface SessionsOptions {
  store: Store;
  claudeBin: string | null;
  /** Workspace root: where new sessions run. */
  root: string;
  skillTools(skill: string): string[];
  observe(line: any): void;
  authorized(req: Req): boolean;
  readBody(req: Req): Promise<any>;
  maxRunning: number;
}

interface Live { child: ChildProcess; lastText: string; gotResult: boolean; cancelled: boolean; timer: NodeJS.Timeout }

export function createSessions(o: SessionsOptions) {
  const { store } = o;
  const live = new Map<string, Live>();
  const subs = new Map<string, Set<Res>>();

  // A session that was mid-turn when the runner stopped can never finish that turn.
  for (const s of store.listSessions({ sources: ['app'], limit: 500 })) {
    if (s.status === 'thinking') store.saveSession({ ...s, status: 'error', note: 'el servidor se reinició a mitad del turno; escribe para continuar' });
  }

  const now = () => new Date().toISOString();
  function send(id: string, event: string, data: unknown) {
    const set = subs.get(id); if (!set) return;
    const msg = `event: ${event}\ndata: ${JSON.stringify(data)}\n\n`;
    for (const res of set) { try { res.write(msg); } catch { set.delete(res); } }
  }
  function update(s: SessionInfo, patch: Partial<SessionInfo>): SessionInfo {
    const next = { ...s, ...patch, updatedAt: now() };
    store.saveSession(next); send(s.id, 'session', next);
    return next;
  }
  function message(s: SessionInfo, role: MessageRole, text: string): SessionMessage {
    const m = store.addMessage(s.id, role, text, now());
    send(s.id, 'message', m);
    return m;
  }

  function runTurn(sid: string, prompt: string, plan: { tools: string[]; model: string; effort: string; system: string }) {
    let s = store.getSession(sid)!;
    if (!o.claudeBin) { update(s, { status: 'error', note: 'no se encontró el CLI de claude en esta máquina' }); return; }
    const args = ['-p', prompt.startsWith('-') ? ' ' + prompt : prompt, '--output-format', 'stream-json', '--verbose',
      '--permission-mode', 'dontAsk', '--max-turns', '80', '--model', plan.model, '--effort', plan.effort,
      '--append-system-prompt', plan.system];
    if (s.claudeSessionId) args.push('--resume', s.claudeSessionId);
    args.push('--allowedTools', ...plan.tools);
    let child: ChildProcess;
    try { child = spawn(o.claudeBin, args, { cwd: s.cwd || o.root, env: { ...process.env }, stdio: ['ignore', 'pipe', 'pipe'], windowsHide: true }); }
    catch { update(s, { status: 'error', note: 'no se pudo iniciar claude' }); return; }
    const L: Live = { child, lastText: '', gotResult: false, cancelled: false, timer: setTimeout(() => kill(sid, 'tiempo agotado'), TURN_TIMEOUT_MS) };
    live.set(sid, L);
    s = update(s, { status: 'thinking', note: null, model: plan.model });
    let buf = ''; let errTail = '';
    child.stdout!.setEncoding('utf8');
    child.stdout!.on('data', (c: string) => {
      buf += c; let i;
      while ((i = buf.indexOf('\n')) >= 0) { const line = buf.slice(0, i).trim(); buf = buf.slice(i + 1); if (line) onLine(sid, L, line); }
    });
    child.stderr!.setEncoding('utf8');
    child.stderr!.on('data', (c: string) => { errTail = (errTail + c).slice(-600); });
    child.on('error', () => { clearTimeout(L.timer); live.delete(sid); update(store.getSession(sid)!, { status: 'error', note: 'no se pudo iniciar claude' }); });
    child.on('close', (code) => {
      clearTimeout(L.timer);
      if (buf.trim()) onLine(sid, L, buf.trim());
      live.delete(sid);
      const cur = store.getSession(sid)!;
      if (L.cancelled) { update(cur, { status: 'cancelled', note: cur.note || 'cancelada' }); return; }
      if (!L.gotResult) {
        const why = /login|auth|401/i.test(errTail) ? 'la sesión de Claude expiró; inicia sesión en Claude Code' : `claude terminó sin resultado (código ${code})`;
        update(cur, { status: 'error', note: why });
      }
    });
  }

  function onLine(sid: string, L: Live, line: string) {
    let ev: any; try { ev = JSON.parse(line); } catch { return; }
    try { o.observe(ev); } catch { /* usage is best effort */ }
    const s = store.getSession(sid)!;
    if (ev.type === 'system' && ev.subtype === 'init' && ev.session_id && s.claudeSessionId !== ev.session_id) {
      update(s, { claudeSessionId: ev.session_id, resumable: true });
    } else if (ev.type === 'assistant' && ev.message && Array.isArray(ev.message.content) && !ev.parent_tool_use_id) {
      let n = 0;
      for (const b of ev.message.content) {
        if (b.type === 'text' && b.text && b.text.trim()) { L.lastText = b.text.trim(); message(s, 'assistant', L.lastText); n++; }
        if (b.type === 'tool_use') { const c = toolChip(b.name, b.input); message(s, 'tool', c.target ? `${c.label} · ${c.target}` : c.label); n++; }
      }
      if (n) update(s, { messages: s.messages + n });
    } else if (ev.type === 'result') {
      L.gotResult = true;
      const turns = s.turns + (ev.num_turns || 0);
      const costUsd = Math.round((s.costUsd + (ev.total_cost_usd || 0)) * 1000) / 1000;
      if (ev.is_error) {
        update(s, { turns, costUsd, status: 'error', note: ev.subtype === 'error_max_turns' ? 'llegó al límite de 80 pasos; responde para continuar' : (typeof ev.result === 'string' ? ev.result.slice(0, 200) : 'la ejecución terminó con error') });
      } else {
        const text = L.lastText || (typeof ev.result === 'string' ? ev.result : '');
        update(s, { turns, costUsd, status: asksUser(text) ? 'waiting' : 'idle', note: null });
      }
    }
  }

  function kill(sid: string, why: string | null) {
    const L = live.get(sid); if (!L) return;
    L.cancelled = true;
    if (why) { const s = store.getSession(sid); if (s) update(s, { note: why }); }
    const pid = L.child.pid;
    if (process.platform === 'win32') execFile('taskkill', ['/PID', String(pid), '/T', '/F'], { windowsHide: true }, () => {});
    else { try { process.kill(pid!, 'SIGTERM'); } catch { /* gone */ } }
  }

  function start(req: StartSession): SessionInfo {
    const plan = firstTurn(req, o.skillTools);
    const t = now();
    const s: SessionInfo = {
      id: crypto.randomBytes(6).toString('hex'), claudeSessionId: null, mode: req.mode, source: 'app', title: plan.title, key: plan.key, branch: null,
      cwd: o.root, status: 'thinking', note: null, model: plan.model, turns: 0, costUsd: 0, messages: 1, createdAt: t, updatedAt: t, resumable: false,
    };
    store.saveSession(s);
    message(s, 'user', req.mode === 'ticket' || req.mode === 'spec' ? plan.prompt : req.text.trim());
    runTurn(s.id, plan.prompt, plan);
    return store.getSession(s.id)!;
  }

  function reply(s: SessionInfo, text: string): SessionInfo {
    message(s, 'user', text);
    // An imported session becomes the app's from here on (it keeps its folder and its Claude session), so the
    // importer stops rewriting it while the app appends to it.
    const owned = store.getSession(s.id)!;
    const next = update(owned, { source: 'app', origin: owned.origin ?? (owned.source === 'app' ? undefined : owned.source), messages: owned.messages + 1 });
    runTurn(next.id, text, { tools: toolsFor(next.mode, o.skillTools), model: next.model || 'sonnet', effort: next.mode === 'spec' || next.mode === 'ticket' ? 'high' : 'medium', system: SYSTEM[next.mode] });
    return store.getSession(next.id)!;
  }

  async function handle(req: Req, res: Res, url: URL): Promise<boolean> {
    const m = /^\/api\/v2\/sessions(?:\/([\w-]{1,80})(?:\/(stream|reply|cancel|close))?)?$/.exec(url.pathname);
    if (!m) return false;
    const [, id, action] = m;
    const running = () => live.size;

    if (req.method === 'GET' && !id) {
      const src = (url.searchParams.get('source') || 'app,terminal').split(',').filter((x) => ['app', 'terminal', 'headless'].includes(x)) as SessionInfo['source'][];
      json(res, 200, { sessions: store.listSessions({ sources: src, q: url.searchParams.get('q') || '', limit: 200 }) });
      return true;
    }
    if (req.method === 'POST' && !id) {
      if (!o.authorized(req)) { json(res, 403, { error: 'Falta el token. Abre la URL que imprimió el servidor.' }); return true; }
      const b = await o.readBody(req).catch(() => null);
      const mode = b && ['idea', 'ticket', 'spec', 'pregunta'].includes(b.mode) ? (b.mode as SessionMode) : null;
      const text = validText(b && b.text);
      const model = b && ['haiku', 'sonnet', 'opus'].includes(b.model) ? b.model : undefined;
      if (!mode || !text) { json(res, 400, { error: 'Elige un modo y escribe entre 1 y 8000 caracteres.' }); return true; }
      if (running() >= o.maxRunning) { json(res, 429, { error: `Ya hay ${o.maxRunning} sesiones trabajando. Espera a que una termine.` }); return true; }
      json(res, 200, { session: start({ mode, text, model }) });
      return true;
    }

    // Transcripts need the token, like the console's (titles in the list do not).
    if (!o.authorized(req)) { json(res, 403, { error: 'Falta el token. Abre la URL que imprimió el servidor.' }); return true; }
    const s = id ? store.getSession(id) : null;
    if (!s) { json(res, 404, { error: 'No existe esa sesión.' }); return true; }

    if (req.method === 'GET' && !action) { json(res, 200, { session: s, messages: store.messagesOf(s.id), running: live.has(s.id) }); return true; }
    if (req.method === 'GET' && action === 'stream') {
      res.writeHead(200, { 'Content-Type': 'text/event-stream; charset=utf-8', 'Cache-Control': 'no-store', Connection: 'keep-alive', 'X-Accel-Buffering': 'no' });
      const after = Number(url.searchParams.get('after')) || 0;
      res.write(`event: session\ndata: ${JSON.stringify(s)}\n\n`);
      for (const msg of store.messagesOf(s.id, { afterId: after })) res.write(`event: message\ndata: ${JSON.stringify(msg)}\n\n`);
      let set = subs.get(s.id); if (!set) { set = new Set(); subs.set(s.id, set); }
      set.add(res);
      const hb = setInterval(() => { try { res.write(': ping\n\n'); } catch { /* closed */ } }, 20_000);
      req.on('close', () => { clearInterval(hb); set!.delete(res); if (!set!.size) subs.delete(s.id); });
      return true;
    }

    if (req.method !== 'POST') { json(res, 405, { error: 'Método no permitido.' }); return true; }
    if (action === 'reply') {
      const b = await o.readBody(req).catch(() => null);
      const text = validText(b && b.text);
      if (!text) { json(res, 400, { error: 'Escribe entre 1 y 8000 caracteres.' }); return true; }
      if (live.has(s.id)) { json(res, 409, { error: 'Espera a que termine el turno actual.' }); return true; }
      if (!s.claudeSessionId || !s.resumable || (s.cwd && !fs.existsSync(s.cwd))) { json(res, 409, { error: 'Esta sesión no se puede continuar (no tiene sesión de Claude o su carpeta ya no existe).' }); return true; }
      if (running() >= o.maxRunning) { json(res, 429, { error: `Ya hay ${o.maxRunning} sesiones trabajando.` }); return true; }
      json(res, 200, { session: reply(s, text) });
      return true;
    }
    if (action === 'cancel') { if (live.has(s.id)) kill(s.id, 'cancelada por ti'); else update(s, { status: 'cancelled', note: 'cancelada por ti' }); json(res, 200, { ok: true }); return true; }
    if (action === 'close') {
      if (live.has(s.id)) { json(res, 409, { error: 'Está trabajando; usa Cancelar.' }); return true; }
      json(res, 200, { session: update(s, { status: 'idle', note: 'cerrada por ti' }) });
      return true;
    }
    json(res, 404, { error: 'Ruta desconocida.' });
    return true;
  }

  function shutdown() { for (const id of live.keys()) kill(id, 'servidor detenido'); }
  return { handle, shutdown, running: () => live.size };
}
