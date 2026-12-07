// Adrian's Office — local, read-only dashboard server. Zero dependencies (Node >= 20).
//   node dashboard/server.mjs          -> http://127.0.0.1:4173
// Reads (never writes): %LOCALAPPDATA%\stratis-triage (log, runs/ names, state.json counters, poll.lock presence),
// %LOCALAPPDATA%\stratis-autoimpl\runs (run.json / result.json / evidence names), features/**/spec.md headers,
// acceptance criteria and latest Validation pass, the names of _autoimpl/SED-* folders, the scheduled task
// \Stratis\Stratis Triage (Get-ScheduledTaskInfo) and whether the autoimpl `enabled` flag exists.
// Only writes: POST /api/automation (token required) pauses/resumes the triage task or renames the autoimpl flag,
// and appends one line per action to %LOCALAPPDATA%\stratis-office\automation-actions.log.
// Mi día (myday/api.mjs; writes need the token) keeps its files under %LOCALAPPDATA%\stratis-office and is the only
// part that writes to Jira: the automatic Tempo worklogs (see myday/hours.mjs).
import http from 'node:http';
import fs from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import { execFile } from 'node:child_process';
import { createConsole } from './console.mjs';
import { STRATIS_ROOT, STRATIS_WORKSPACE } from './config.mjs';
import { createMyDay } from './myday/api.mjs';
import { createLibrary, prefetch as prefetchBooks } from './library/library.mjs';

const HERE = path.dirname(fileURLToPath(import.meta.url));
const ROOT = STRATIS_ROOT; // the Stratis workspace (config.mjs), not this folder
const PUBLIC = path.join(HERE, 'public');
const PORT = Number(process.env.PORT) || 4173;
const HOST = '127.0.0.1';
const LOCAL = process.env.LOCALAPPDATA || path.join(process.env.USERPROFILE || '', 'AppData', 'Local');
const TRIAGE_DIR = path.join(LOCAL, 'stratis-triage');
const TRIAGE_RUNS = path.join(TRIAGE_DIR, 'runs');
const AUTOIMPL_RUNS = path.join(LOCAL, 'stratis-autoimpl', 'runs');
const FEATURES = path.join(ROOT, 'features');
const AUTOIMPL_WT = path.join(ROOT, '_autoimpl');
const TRIAGE_TIMEOUT_MIN = 15; // Invoke-TriagePoll.ps1 -TimeoutMinutes default
const AUTOIMPL_TIMEOUT_MIN = 30; // Invoke-AutoImpl.ps1 -TimeoutMinutes default

// ---------------------------------------------------------------- helpers
const readText = (p) => { try { return fs.readFileSync(p, 'utf8').replace(/^﻿/, ''); } catch { return null; } };
const readJson = (p) => { const t = readText(p); if (!t) return null; try { return JSON.parse(t); } catch { return null; } };
const statOf = (p) => { try { return fs.statSync(p); } catch { return null; } };
const listDir = (p) => { try { return fs.readdirSync(p, { withFileTypes: true }); } catch { return []; } };

function sanitize(s) {
  if (s == null) return s;
  return String(s)
    .replace(/\[([^\]]+)\]\([^)]*\)/g, '$1')
    .replace(/https?:\/\/\S+/g, '[enlace]')
    .replace(/[A-Za-z]:\\[^\s'"]*/g, '[ruta local]')
    .replace(/[\w.+-]+@[\w-]+\.[\w.]+/g, '[correo]')
    .replace(/\b[\w.-]+\.(atlassian\.net|amazonaws\.com|bitbucket\.org)\b/gi, '[host]');
}
// Some log lines were written by PowerShell in a legacy code page and read back as UTF-8 mojibake ("sesiÃ³n").
function fixMojibake(s) {
  if (!/Ã|Â/.test(s)) return s;
  try { const t = Buffer.from(s, 'latin1').toString('utf8'); return t.includes('�') ? s : t; } catch { return s; }
}
function iso(d) {
  const p = (n) => String(n).padStart(2, '0');
  const off = -d.getTimezoneOffset(); const sign = off >= 0 ? '+' : '-';
  return `${d.getFullYear()}-${p(d.getMonth() + 1)}-${p(d.getDate())}T${p(d.getHours())}:${p(d.getMinutes())}:${p(d.getSeconds())}${sign}${p(Math.floor(Math.abs(off) / 60))}:${p(Math.abs(off) % 60)}`;
}
// "20261205-131005" or "20261205131005" -> Date (local)
function parseStamp(s) {
  const m = /^(\d{4})(\d{2})(\d{2})-?(\d{2})(\d{2})(\d{2})$/.exec(s);
  return m ? new Date(+m[1], +m[2] - 1, +m[3], +m[4], +m[5], +m[6]) : null;
}

// ---------------------------------------------------------------- triage + autoimpl log
function readLogLines() {
  const files = listDir(TRIAGE_DIR).filter((d) => d.isFile() && /^triage-\d{4}-\d{2}\.log$/.test(d.name)).map((d) => d.name).sort();
  const out = [];
  for (const f of files) {
    const text = readText(path.join(TRIAGE_DIR, f)) || '';
    for (const raw of text.split(/\r?\n/)) {
      const line = raw.trim(); if (!line) continue;
      try { const o = JSON.parse(fixMojibake(line)); if (o && o.ts) out.push(o); } catch { /* skip malformed */ }
    }
  }
  return out;
}

const TRIAGE_RESULT = {
  TRIAGE_OK: ['ok', 'Triage completado'], TRIAGE_FOLLOWUP: ['ok', 'Seguimiento publicado'],
  TRIAGE_SKIP: ['info', 'Triage omitido'], TRIAGE_FAIL: ['fail', 'Triage falló'],
  timeout: ['fail', 'Triage excedió el tiempo'], auth_error: ['fail', 'Sesión de Claude expirada'], error: ['fail', 'Triage con error'],
};
const NOTE = {
  activated: ['info', 'Triage activado'], daily_cap: ['warn', 'Cupo diario alcanzado'],
  skipped_after_failures: ['warn', 'Omitido tras 2 fallas'], jira_unreachable: ['warn', 'Jira no respondió'],
  cycle_error: ['fail', 'Error en el ciclo'], autoimpl_error: ['fail', 'Error al lanzar AutoImpl'],
  alert_failed: ['info', 'No se pudo mostrar la notificación'],
  no_token: ['fail', 'Alerta: falta el token de Jira'], jira_auth_error: ['fail', 'Alerta: Jira rechazó el token'], auth_error: ['fail', 'Alerta: sesión de Claude expirada'],
};

function readArchives() {
  return listDir(AUTOIMPL_RUNS).filter((d) => d.isDirectory()).map((d) => {
    const m = /^(SED-\d+)-(\d{14})$/.exec(d.name); if (!m) return null;
    const dir = path.join(AUTOIMPL_RUNS, d.name);
    const run = readJson(path.join(dir, 'run.json'));
    const res = readJson(path.join(dir, 'result.json'));
    const evidence = listDir(path.join(dir, 'evidence')).filter((f) => f.isFile() && /\.(png|txt)$/i.test(f.name)).map((f) => f.name);
    const at = parseStamp(m[2]);
    return {
      id: d.name, key: m[1], archivedAt: at ? iso(at) : null,
      result: run ? run.result : null, reason: run ? sanitize(run.reason) : null,
      summary: sanitize((run && run.summary) || (res && res.summary) || null),
      branch: (run && run.branch) || null, slug: (run && run.slug) || null, kind: (run && run.kind) || (res && res.kind) || null,
      files: run ? run.files : null, lines: run ? run.lines : null, durationMin: run ? run.durationMin : null,
      testsExit: run ? run.testsExit : null, buildExit: run ? run.buildExit : null, repaired: !!(run && run.repaired),
      evidenceText: run ? sanitize(run.evidence) : null, wsPushed: run ? run.wsPushed : null,
      prTitle: res ? sanitize(res.prTitle) : null,
      assumptions: res && Array.isArray(res.assumptions) ? res.assumptions.length : null,
      openQuestions: res && Array.isArray(res.openQuestions) ? res.openQuestions.length : null,
      verifyMode: res && res.verify ? res.verify.mode : null,
      evidenceFiles: evidence,
    };
  }).filter(Boolean).sort((a, b) => (b.archivedAt || '').localeCompare(a.archivedAt || ''));
}

function buildEvents(lines, archives) {
  const events = [];
  const runTimes = lines.filter((l) => !l.event && l.result === 'auth_error').map((l) => Date.parse(l.ts));
  for (const l of lines) {
    const ts = l.ts;
    if (l.event === 'autoimpl') {
      if (l.republished) { events.push({ ts, pipeline: 'autoimpl', kind: 'note', key: l.key || null, status: 'info', label: 'Comentario republicado en Jira', detail: '', meta: {} }); continue; }
      const status = l.result === 'ok' ? 'ok' : l.result === 'fallido' ? 'fail' : 'info';
      let label = l.result === 'ok' ? 'Implementado' : l.result === 'fallido' ? 'Implementación fallida' : l.result === 'ok-sin-push' ? 'Implementado sin push' : `Resultado: ${l.result}`;
      if (l.preliminar) label += ' (preliminar)';
      const t = Date.parse(ts);
      const arc = archives.find((a) => a.key === l.key && a.archivedAt && t - Date.parse(a.archivedAt) >= -5000 && t - Date.parse(a.archivedAt) < 15 * 60000);
      const meta = {
        slug: l.slug, kind: l.kind, branch: l.branch, files: l.files, lines: l.lines, testsExit: l.testsExit, repaired: l.repaired,
        buildExit: l.buildExit, durationMin: l.durationMin, numTurns: l.numTurns, cost: l.costUsdEquivalent, preliminar: !!l.preliminar,
        publishError: l.publishError ? true : undefined, wsPushed: l.wsPushed,
        assumptions: arc ? arc.assumptions : undefined, openQuestions: arc ? arc.openQuestions : undefined,
        prTitle: arc ? arc.prTitle : undefined, evidenceFiles: arc ? arc.evidenceFiles.length : undefined,
      };
      let detail = sanitize(l.summary || l.reason || '');
      if (l.evidence) detail += (detail ? ' · ' : '') + 'Navegador: ' + sanitize(l.evidence);
      events.push({ ts, pipeline: 'autoimpl', kind: 'run', key: l.key, result: l.result, status, label, detail, meta });
    } else if (l.event) {
      // Alert lines that only repeat a run's auth_error are folded into that run.
      if (l.event === 'auth_error' && runTimes.some((r) => Math.abs(r - Date.parse(ts)) < 5000)) continue;
      const [status, label] = NOTE[l.event] || ['info', l.event];
      let detail = '';
      if (l.event === 'activated') detail = `desde ${l.activatedAt}`;
      else if (l.event === 'daily_cap') detail = `cupo: ${l.cap}`;
      else detail = sanitize(l.message || l.error || '');
      events.push({ ts, pipeline: l.event === 'autoimpl_error' ? 'autoimpl' : 'triage', kind: 'note', key: l.key || null, status, label, detail, meta: {} });
    } else if (l.key && l.result) {
      const [status, label] = TRIAGE_RESULT[l.result] || ['info', l.result];
      const detail = l.kind === 'followup' ? 'seguimiento de respuestas' : l.kind === 'new' ? 'ticket nuevo' : '';
      events.push({ ts, pipeline: 'triage', kind: 'run', key: l.key, result: l.result, status, label, detail,
        meta: { kind: l.kind, durationSec: l.durationSec, numTurns: l.numTurns, cost: l.costUsdEquivalent, exitCode: l.exitCode } });
    }
  }
  return events.sort((a, b) => Date.parse(b.ts) - Date.parse(a.ts));
}

const STAGE = {
  TRIAGE_OK: 'triado', TRIAGE_FOLLOWUP: 'seguimiento', TRIAGE_SKIP: 'omitido', TRIAGE_FAIL: 'triage falló',
  auth_error: 'triage falló', timeout: 'triage falló', error: 'triage falló',
  ok: 'implementado', 'ok-sin-push': 'implementado sin push', fallido: 'implementación falló',
};
function counters(events) {
  const now = new Date();
  const today = new Date(now); today.setHours(0, 0, 0, 0);
  const week = new Date(today); week.setDate(week.getDate() - ((week.getDay() + 6) % 7));
  const out = {};
  for (const p of ['triage', 'autoimpl']) {
    const runs = events.filter((e) => e.pipeline === p && e.kind === 'run');
    const wk = runs.filter((e) => Date.parse(e.ts) >= week);
    const td = runs.filter((e) => Date.parse(e.ts) >= today);
    out[p] = {
      today: td.length, todayOk: td.filter((e) => e.status === 'ok').length, todayFail: td.filter((e) => e.status === 'fail').length, week: wk.length,
      ok: wk.filter((e) => e.status === 'ok').length, fail: wk.filter((e) => e.status === 'fail').length, total: runs.length,
      lastTs: runs[0] ? runs[0].ts : null, lastLabel: runs[0] ? runs[0].label : null, lastStatus: runs[0] ? runs[0].status : null,
    };
  }
  return out;
}
function tickets(events) {
  const map = new Map();
  for (const e of [...events].reverse()) {
    if (!e.key || e.kind !== 'run') continue;
    const t = map.get(e.key) || { key: e.key, stages: [] };
    const stage = STAGE[e.result] || e.result;
    t.stage = e.meta && e.meta.preliminar ? `${stage} (preliminar)` : stage;
    t.status = e.status; t.ts = e.ts; t.pipeline = e.pipeline;
    if (!t.stages.includes(stage)) t.stages.push(stage);
    // Only a successful AutoImpl run pushes its branch; a later failure clears it.
    if (e.pipeline === 'autoimpl') t.branch = e.result === 'ok' && e.meta && e.meta.branch ? e.meta.branch : null;
    if (e.meta && e.meta.slug) t.repo = e.meta.slug;
    if (e.pipeline === 'autoimpl' && e.result === 'ok' && e.meta && e.meta.prTitle) t.prTitle = e.meta.prTitle;
    map.set(e.key, t);
  }
  return [...map.values()].sort((a, b) => Date.parse(b.ts) - Date.parse(a.ts));
}

function activeRuns(lines) {
  const now = Date.now();
  const active = [];
  // Triage: a runs/<KEY>-<stamp>.json whose run has not been logged yet and is still within the timeout.
  for (const d of listDir(TRIAGE_RUNS)) {
    const m = /^(SED-\d+)-(\d{8}-\d{6})\.json$/.exec(d.name); if (!m) continue;
    const started = parseStamp(m[2]); if (!started) continue;
    if (now - started.getTime() > (TRIAGE_TIMEOUT_MIN + 2) * 60000) continue;
    const logged = lines.some((l) => !l.event && l.key === m[1] && Date.parse(l.ts) >= started.getTime() - 1000);
    if (!logged) active.push({ pipeline: 'triage', key: m[1], since: iso(started) });
  }
  // AutoImpl: disposable worktree folder _autoimpl/<KEY>/ exists (removed when the run ends).
  for (const d of listDir(AUTOIMPL_WT)) {
    if (!d.isDirectory() || !/^SED-\d+$/.test(d.name)) continue;
    const st = statOf(path.join(AUTOIMPL_WT, d.name));
    if (st && now - st.mtimeMs < (AUTOIMPL_TIMEOUT_MIN + 15) * 60000) active.push({ pipeline: 'autoimpl', key: d.name, since: iso(st.mtime) });
  }
  return active;
}

// ---------------------------------------------------------------- specs
const specCache = new Map();
function findSpecs(dir, acc = []) {
  for (const d of listDir(dir)) {
    const p = path.join(dir, d.name);
    if (d.isDirectory()) { if (d.name !== 'node_modules' && !d.name.startsWith('.')) findSpecs(p, acc); }
    else if (d.name === 'spec.md') acc.push(p);
  }
  return acc;
}
// Text of a "## <heading>" section (up to the next "## ").
function h2Section(full, re) {
  const lines = full.split(/\r?\n/); const out = []; let on = false;
  for (const l of lines) {
    if (/^##\s/.test(l)) { if (on) break; on = re.test(l); continue; }
    if (on) out.push(l);
  }
  return on || out.length ? out.join('\n') : null;
}
function acceptance(full) {
  const sec = h2Section(full, /^##\s+(Acceptance criteria|Criterios de aceptaci[oó]n)\s*$/i) || full;
  const done = (sec.match(/^\s*[-*]\s+\[[xX]\]/gm) || []).length;
  const open = (sec.match(/^\s*[-*]\s+\[ \]/gm) || []).length;
  return done + open ? { done, total: done + open } : null;
}
// Latest "### Pass YYYY-MM-DD" under "## Validation": counts the ✅ / ⚠️ / ❌ rows of its table.
function latestValidation(full) {
  const sec = h2Section(full, /^##\s+Validation\b/i); if (!sec) return null;
  const passes = [...sec.matchAll(/^###\s+Pass\s+(\d{4}-\d{2}-\d{2})[^\n]*$/gm)];
  if (!passes.length) return null;
  const last = passes[passes.length - 1];
  const rest = sec.slice(last.index + last[0].length);
  const body = rest.split(/^###\s/m)[0];
  let ok = 0, warn = 0, fail = 0;
  for (const l of body.split(/\r?\n/)) {
    if (!/^\s*\|/.test(l) || /^\s*\|[\s:|-]+\|\s*$/.test(l)) continue;
    if (/❌/.test(l)) fail++; else if (/⚠/.test(l)) warn++; else if (/✅/.test(l)) ok++;
  }
  return ok + warn + fail ? { date: last[1], ok, warn, fail, total: ok + warn + fail } : null;
}
// Progress label/% , next action and group, from status + criteria + validation.
function specDerived(s) {
  const v = s.validation; const c = s.criteria;
  let progress, pct;
  if (v) {
    pct = Math.round((v.ok / v.total) * 100);
    progress = v.warn + v.fail === 0 ? 'validación completa' : `validación ${v.ok} ✓${v.warn ? ` · ${v.warn} ⚠` : ''}${v.fail ? ` · ${v.fail} ✗` : ''}`;
  } else if (s.status === 'Draft') { progress = 'por aprobar'; pct = 0; }
  else if (c) { progress = `criterios ${c.done}/${c.total}`; pct = Math.round((c.done / c.total) * 100); }
  else { progress = 'sin criterios'; pct = 0; }
  let next = null;
  if (s.status === 'Draft') next = 'Revisar y aprobar';
  else if (s.status === 'Approved' || s.status === 'In review') next = !v ? 'Implementar' : v.warn + v.fail > 0 || (c && c.done < c.total) ? 'Continuar impl.' : 'Ver validación';
  else if (s.status === 'Implemented') next = v ? 'Ver validación' : null;
  const group = s.status === 'Draft' ? 'borradores' : s.status === 'Implemented' ? 'implementados' : s.status === 'Obsolete' ? 'obsoletos' : 'activos';
  return { progress, pct, next, group };
}
function parseSpec(file) {
  const st = statOf(file); if (!st) return null;
  const cached = specCache.get(file);
  if (cached && cached.mtimeMs === st.mtimeMs) return cached.spec;
  const full = (readText(file) || '').slice(0, 400000);
  const text = full.slice(0, 20000);
  const rel = path.relative(ROOT, file).split(path.sep).join('/');
  const parts = rel.split('/');
  const discipline = parts[1] || '';
  const keyDirs = parts.slice(2, -1).filter((s) => /^(SED|LEGACY)-\d+/i.test(s));
  const keyDir = keyDirs[keyDirs.length - 1] || parts[parts.length - 2];
  const key = (/^((?:SED|LEGACY)-\d+)/i.exec(keyDir) || [null, keyDir])[1].toUpperCase();
  const field = (name) => { const m = new RegExp(`^>\\s*\\*\\*${name}:\\*\\*\\s*(.+?)\\s*$`, 'mi').exec(text); return m ? m[1].trim() : null; };
  const h1 = /^#\s+(.+)$/m.exec(text);
  let title = h1 ? h1[1].trim() : null;
  if (title) title = title.replace(/^(SPEC|FEATURE)\s+[\w-]+\s+—\s+/i, '').replace(/^(SED|LEGACY)-\d+\s+—\s+/i, '');
  const statusRaw = field('Status');
  const status = statusRaw ? statusRaw.split(/\s+[—(]|\s+-\s/)[0].replace(/[*`]/g, '').trim() : null;
  const exp = /^\|\s*Resultado esperado\s*\|\s*(.+?)\s*\|/mi.exec(text);
  const jiraRaw = field('Jira');
  const jm = jiraRaw ? /\b(SED-\d+)\b/i.exec(jiraRaw) : null;
  const jira = jm ? jm[1].toUpperCase() : /^SED-\d+$/.test(key) ? key : null;
  const br = (field('Branch') || '').replace(/[`*]/g, '').trim().split(/\s+/)[0];
  const branch = br && /^[\w.\/-]+$/.test(br) && /\//.test(br) ? br : null;
  const criteria = acceptance(full);
  const validation = latestValidation(full);
  const spec = {
    key, discipline, folder: parts[parts.length - 2], path: rel, title: sanitize(title), status, statusRaw: sanitize(statusRaw),
    date: field('Date'), objective: sanitize(field('Objective')), expected: exp ? sanitize(exp[1]) : null,
    mtime: iso(st.mtime), subtask: parts.includes('subtasks') || keyDirs.length > 1,
    jira, branch, criteria, validation,
    parentKey: keyDirs.length > 1 ? (/^((?:SED|LEGACY)-\d+)/i.exec(keyDirs[0]) || [null, null])[1].toUpperCase() : null,
  };
  Object.assign(spec, specDerived(spec));
  specCache.set(file, { mtimeMs: st.mtimeMs, spec });
  return spec;
}
const getSpecs = () => findSpecs(FEATURES).map(parseSpec).filter(Boolean);

// ---------------------------------------------------------------- endpoints
function getRuns() {
  const lines = readLogLines();
  const archives = readArchives();
  return { lines, archives, events: buildEvents(lines, archives), active: activeRuns(lines) };
}
// ---------------------------------------------------------------- live sessions (Claude Code hooks)
// dashboard/hooks/office-event.mjs appends sanitized lines to %LOCALAPPDATA%\stratis-office\events.jsonl.
const OFFICE_DIR = path.join(LOCAL, 'stratis-office');
const LIVE_WINDOW_MS = 2 * 24 * 3600 * 1000;
const AGENT_EXPIRE_MS = 30 * 60000;
const SKILL_ACTIVE_MS = 20 * 60000;
const PIPELINE_CMDS = /^(stratis-triage|stratis-autoimpl)$/;
const bare = (s) => String(s || '').replace(/^\//, '').split(':').pop();
const CHAR_FOR = (name) => {
  const n = bare(name);
  if (/investigator/.test(n)) return 'investigator';
  if (/reviewer/.test(n)) return 'reviewer';
  if (/^stratis-(spec|generate-task|sprint)$/.test(n)) return 'specwriter';
  if (/^stratis-triage$/.test(n)) return 'triage';
  if (/^stratis-(autoimpl|spec-impl)$/.test(n)) return 'autoimpl';
  return '';
};
function readOfficeEvents() {
  const cutoff = Date.now() - LIVE_WINDOW_MS; const out = [];
  for (const f of ['events.jsonl.1', 'events.jsonl']) {
    const text = readText(path.join(OFFICE_DIR, f)); if (!text) continue;
    for (const raw of text.split(/\r?\n/)) {
      if (!raw.trim()) continue;
      try { const o = JSON.parse(raw); const t = Date.parse(o.ts); if (o && o.event && t >= cutoff) { o.t = t; out.push(o); } } catch { /* bad line */ }
    }
  }
  return out.sort((a, b) => a.t - b.t);
}
function buildLive() {
  const evs = readOfficeEvents(); const now = Date.now();
  const sessions = new Map(); const feed = []; const recentStops = [];
  const S = (id) => { if (!sessions.has(id)) sessions.set(id, { id, started: null, ended: null, last: 0, entry: null, dir: null, first: null, current: null, agents: [] }); return sessions.get(id); };
  for (const e of evs) {
    const s = S(e.session || '?'); s.last = Math.max(s.last, e.t);
    if (e.entry) s.entry = e.entry; if (e.dir) s.dir = sanitize(e.dir);
    const add = (label, detail, status, chars) => feed.push({ ts: iso(new Date(e.t)), pipeline: 'sesiones', kind: 'note', key: null, status, label, detail: sanitize(detail), meta: {}, chars: chars || '' });
    switch (e.event) {
      case 'SessionStart': s.started = e.t; s.ended = null; add('Sesión iniciada', `sesión ${s.id}${e.source ? ' · ' + e.source : ''}`, 'info'); break;
      case 'SessionEnd': s.ended = e.t; s.current = null; s.agents = []; add('Sesión terminada', `sesión ${s.id}${e.reason ? ' · ' + e.reason : ''}`, 'info'); break;
      case 'UserPromptSubmit': if (e.command) { if (!s.first) s.first = bare(e.command); s.current = { name: bare(e.command), since: e.t }; add(`/${bare(e.command)} en curso`, `sesión ${s.id}`, 'info', CHAR_FOR(e.command)); } break;
      case 'PreToolUse':
        if (e.tool === 'Skill' && e.skill) { if (!s.first) s.first = bare(e.skill); s.current = { name: bare(e.skill), since: e.t }; add(`Skill ${bare(e.skill)} en curso`, `sesión ${s.id}`, 'info', CHAR_FOR(e.skill)); }
        if (e.tool === 'Agent' && e.agent) s.agents.push({ key: 'pre:' + e.t, agent: e.agent, since: e.t, last: e.t });
        break;
      case 'SubagentStart': {
        const i = s.agents.findIndex((a) => a.key.startsWith('pre:') && a.agent === e.agent);
        if (i >= 0) s.agents.splice(i, 1);
        s.agents.push({ key: 'id:' + (e.agentId || e.t), agent: e.agent || 'general-purpose', since: e.t, last: e.t });
        // Only named stratis-* subagents go to the feed; generic helpers would flood it.
        if (/^stratis-/.test(e.agent || '')) add(`Subagente ${e.agent} trabajando`, `sesión ${s.id}`, 'info', CHAR_FOR(e.agent)); break;
      }
      case 'SubagentStop': {
        let i = s.agents.findIndex((a) => a.key === 'id:' + e.agentId);
        if (i < 0) i = s.agents.findIndex((a) => a.agent === e.agent);
        const a = i >= 0 ? s.agents.splice(i, 1)[0] : null;
        const name = e.agent || (a && a.agent) || 'subagente';
        recentStops.push({ agent: name, session: s.id, at: iso(new Date(e.t)) });
        if (/^stratis-/.test(name)) add(`Subagente ${name} terminó`, `sesión ${s.id}`, 'ok', CHAR_FOR(name)); break;
      }
      case 'PostToolUse': if (e.tool === 'Agent') { const i = s.agents.findIndex((a) => a.key.startsWith('pre:') && a.agent === e.agent); if (i >= 0) s.agents.splice(i, 1); } break;
      default: break;
    }
  }
  const list = [...sessions.values()].map((s) => {
    const alive = !s.ended && now - s.last < AGENT_EXPIRE_MS;
    const kind = s.first && PIPELINE_CMDS.test(s.first) ? 'pipeline' : s.entry === 'sdk-cli' ? 'headless' : 'interactive';
    const agents = alive ? s.agents.filter((a) => now - Math.max(a.since, s.last) < AGENT_EXPIRE_MS) : [];
    const current = alive && s.current && now - s.last < SKILL_ACTIVE_MS ? s.current : null;
    return {
      id: s.id, kind, dir: s.dir, alive,
      started: s.started ? iso(new Date(s.started)) : null, ended: s.ended ? iso(new Date(s.ended)) : null, last: s.last ? iso(new Date(s.last)) : null,
      current: current ? { name: current.name, since: iso(new Date(current.since)) } : null,
      agents: agents.map((a) => ({ agent: a.agent, since: iso(new Date(a.since)) })),
    };
  }).sort((a, b) => (b.last || '').localeCompare(a.last || ''));
  return {
    live: {
      sessions: list.slice(0, 20),
      activeAgents: list.flatMap((s) => s.agents.map((a) => ({ agent: a.agent, session: s.id, since: a.since }))),
      activeSkills: list.filter((s) => s.current).map((s) => ({ skill: s.current.name, session: s.id, kind: s.kind, since: s.current.since })),
      recentAgentStops: recentStops.filter((r) => now - Date.parse(r.at) < 10 * 60000),
    },
    feed,
  };
}

// ---------------------------------------------------------------- Jira (read-only, cached)
// Credentials come from the same DPAPI file the triage uses (Set-TriageToken.ps1). A PowerShell child prints only
// the Basic auth value; it is kept in memory, never logged and never sent to the browser.
const TOKEN_FILE = path.join(TRIAGE_DIR, 'jira-token.xml');
const POLL_SCRIPT = path.join(ROOT, 'scripts', 'triage', 'Invoke-TriagePoll.ps1');
const JIRA_EVERY_MS = 5 * 60000;
const jira = { state: 'off', reason: 'sin consultar', at: null, issues: [], fresh: [], specStatus: {}, sprint: null };
let jiraAuth = null;
function jiraBase() {
  const m = /\$JiraBase\s*=\s*'(https:\/\/[^']+)'/.exec(readText(POLL_SCRIPT) || '');
  return m ? m[1] : null;
}
function loadAuth() {
  return new Promise((resolve) => {
    const ps = "$ErrorActionPreference='Stop'; $c = Import-Clixml -Path (Join-Path $env:LOCALAPPDATA 'stratis-triage\\jira-token.xml'); " +
      "$p = '{0}:{1}' -f $c.UserName, $c.GetNetworkCredential().Password; [Console]::Out.Write([Convert]::ToBase64String([Text.Encoding]::UTF8.GetBytes($p)))";
    execFile('powershell.exe', ['-NoProfile', '-NonInteractive', '-Command', ps], { windowsHide: true, timeout: 20000 }, (err, stdout) => {
      const v = String(stdout || '').trim();
      resolve(!err && /^[A-Za-z0-9+/=]{8,}$/.test(v) ? v : null);
    });
  });
}
const STAGE_BY_LABEL = [['ia-impl-fallido', 'implementación falló'], ['ia-implementado', 'implementado'], ['ia-dudas-resueltas', 'dudas resueltas'], ['ia-sin-frontend', 'sin frontend'], ['ia-triage', 'triado']];
function shapeIssue(it) {
  const f = it.fields || {}; const labels = (f.labels || []).filter((l) => /^ia-/.test(l));
  const hit = STAGE_BY_LABEL.find(([l]) => labels.includes(l));
  const repo = labels.map((l) => /^ia-repo-([\w-]+)$/.exec(l)).find(Boolean);
  return {
    key: it.key, summary: sanitize(String(f.summary || '').slice(0, 140)), status: f.status ? f.status.name : null, done: !!(f.status && f.status.statusCategory && f.status.statusCategory.key === 'done'),
    type: f.issuetype ? f.issuetype.name : null, labels, stage: hit ? hit[1] : null, repo: repo ? repo[1] : null,
    updated: f.updated ? iso(new Date(f.updated)) : null, created: f.created ? iso(new Date(f.created)) : null,
    parent: f.parent && f.parent.key ? f.parent.key : null,
    sprints: Array.isArray(f[SPRINT_FIELD]) ? f[SPRINT_FIELD].filter((s) => s && s.id).map((s) => ({
      id: s.id, name: sanitize(String(s.name || '')).slice(0, 80), state: s.state, boardId: s.boardId || null,
      start: s.startDate || null, end: s.endDate || null })) : [],
  };
}
// ---------------------------------------------------------------- sprint scope
// Default panel scope: current sprint + previous sprint + Error tickets in the backlog (no sprint, not done).
const SPRINT_FIELD = 'customfield_10020';
const MAIN_BOARD = 514;
const SCOPE_RANK = { actual: 3, anterior: 2, fix: 1 };
const sprintOf = (s) => (s ? { id: s.id, name: s.name, boardId: s.boardId, start: s.start, end: s.end, state: s.state } : null);
function pickSprints(openIssues, closedIssues) {
  const all = (list) => list.flatMap((i) => i.sprints || []);
  const active = all(openIssues).filter((s) => s.state === 'active');
  const current = active.find((s) => s.boardId === MAIN_BOARD) || active[0] || null;
  const board = current ? current.boardId : MAIN_BOARD;
  const closed = all(closedIssues).filter((s) => s.state === 'closed' && s.boardId === board && s.end)
    .sort((a, b) => Date.parse(b.end) - Date.parse(a.end));
  return { current: sprintOf(current), previous: sprintOf(closed[0] || null) };
}
// Builds { KEY: 'actual' | 'anterior' | 'fix' }; parents and subtasks share the best tag.
function buildScope(issues, current, previous, subtasks) {
  const map = {};
  const put = (k, tag) => { if (k && (!map[k] || SCOPE_RANK[tag] > SCOPE_RANK[map[k]])) map[k] = tag; };
  for (const it of issues) {
    const ids = (it.sprints || []).map((s) => s.id);
    const tag = current && ids.includes(current.id) ? 'actual' : previous && ids.includes(previous.id) ? 'anterior' : 'fix';
    put(it.key, tag); put(it.parent, tag);
  }
  for (const st of subtasks) if (st.parent && map[st.parent]) put(st.key, map[st.parent]);
  return map;
}
async function pollJira() {
  try {
    if (!fs.existsSync(TOKEN_FILE)) { Object.assign(jira, { state: 'off', reason: 'sin token', at: iso(new Date()) }); return; }
    const base = jiraBase(); if (!base) { Object.assign(jira, { state: 'off', reason: 'sin sitio', at: iso(new Date()) }); return; }
    if (!jiraAuth) jiraAuth = await loadAuth();
    if (!jiraAuth) { Object.assign(jira, { state: 'off', reason: 'no se pudo leer el token', at: iso(new Date()) }); return; }
    const FIELDS = `summary,status,labels,updated,created,issuetype,parent,${SPRINT_FIELD}`;
    // One read-only JQL search (GET), up to `pages` pages. Returns { issues } or { error: status }.
    const search = async (jql, pages) => {
      const out = []; let next = null;
      for (let page = 0; page < pages; page++) {
        const q = `/rest/api/3/search/jql?jql=${encodeURIComponent(jql)}&fields=${FIELDS}&maxResults=100${next ? '&nextPageToken=' + encodeURIComponent(next) : ''}`;
        const r = await fetch(base + q, { headers: { Authorization: 'Basic ' + jiraAuth, Accept: 'application/json' }, signal: AbortSignal.timeout(20000) });
        if (!r.ok) return { error: r.status };
        const j = await r.json();
        for (const it of j.issues || []) out.push(shapeIssue(it));
        next = j.nextPageToken; if (!next || j.isLast) break;
      }
      return { issues: out };
    };
    const main = await search('project = SED AND labels in (ia-triage, ia-implementado, ia-impl-fallido, ia-dudas-resueltas) AND updated >= -30d ORDER BY updated DESC', 4);
    if (main.error === 401 || main.error === 403) { jiraAuth = null; Object.assign(jira, { state: 'off', reason: `token rechazado (${main.error})`, at: iso(new Date()) }); return; }
    if (main.error) { Object.assign(jira, { state: 'off', reason: `error ${main.error}`, at: iso(new Date()) }); return; }
    // Recent tickets the triage has not touched yet (not subtasks). Non-fatal.
    const fresh = await search('project = SED AND created >= -14d AND issuetype not in subTaskIssueTypes() AND statusCategory != Done AND (labels is EMPTY OR labels not in (ia-triage)) ORDER BY created DESC', 1);
    // Status of each spec's ticket, in batches of 50 keys. Non-fatal; a batch with an unknown key is skipped.
    const specStatus = {};
    const keys = [...new Set(getSpecs().map((s) => s.jira).filter((k) => /^SED-\d+$/.test(k || '')))];
    for (let i = 0; i < keys.length; i += 50) {
      const r = await search(`key in (${keys.slice(i, i + 50).join(',')})`, 1);
      for (const it of r.issues || []) specStatus[it.key] = { status: it.status, type: it.type, parent: it.parent };
    }
    // Sprint scope. Non-fatal: on any error the panel shows everything ("sin datos de sprint").
    let sprint = null;
    try {
      const open = await search('project = SED AND sprint in openSprints() ORDER BY updated DESC', 1);
      const closed = await search('project = SED AND sprint in closedSprints() AND updated >= -60d ORDER BY updated DESC', 3);
      if (!open.error && !closed.error) {
        const { current, previous } = pickSprints(open.issues, closed.issues);
        const ors = [current && `sprint = ${Number(current.id)}`, previous && `sprint = ${Number(previous.id)}`, '(issuetype = Error AND sprint is EMPTY AND statusCategory != Done)'].filter(Boolean);
        const scoped = await search(`project = SED AND (${ors.join(' OR ')}) ORDER BY updated DESC`, 8);
        if (!scoped.error) {
          // Subtasks of in-scope parents that carry no sprint of their own.
          const parents = [...new Set(scoped.issues.filter((i) => !i.parent).map((i) => i.key))];
          const subs = [];
          for (let i = 0; i < parents.length && i < 200; i += 50) {
            const r = await search(`parent in (${parents.slice(i, i + 50).join(',')})`, 2);
            subs.push(...(r.issues || []));
          }
          sprint = { current, previous, keys: buildScope(scoped.issues, current, previous, subs), at: iso(new Date()) };
        }
      }
    } catch { sprint = null; }
    Object.assign(jira, { state: 'ok', reason: null, at: iso(new Date()), issues: main.issues, fresh: fresh.issues || jira.fresh || [], specStatus: Object.keys(specStatus).length ? specStatus : jira.specStatus || {}, sprint: sprint || jira.sprint });
  } catch (e) {
    // Only the error kind is logged (never headers or the token); it helps tell a code error from a network one.
    console.error(`Jira: ${e && e.name}: ${sanitize(String(e && e.message)).slice(0, 160)}`);
    Object.assign(jira, { state: 'off', reason: e && e.name === 'TimeoutError' ? 'sin respuesta' : 'sin red', at: iso(new Date()) });
  }
}
function mergeJira(list) {
  if (jira.state !== 'ok') return list;
  const map = new Map(list.map((t) => [t.key, t]));
  for (const it of jira.issues) {
    const t = map.get(it.key) || { key: it.key, stages: [], ts: it.updated, pipeline: 'jira' };
    if (it.stage) { t.stage = it.stage; t.status = it.stage.includes('falló') ? 'fail' : it.stage === 'implementado' ? 'ok' : 'info'; if (!t.stages.includes(it.stage)) t.stages.push(it.stage); }
    t.summary = it.summary; t.jiraStatus = it.status; t.jiraDone = it.done; t.labels = it.labels; t.type = it.type;
    if (it.repo) t.repo = it.repo;
    if (Date.parse(it.updated) > Date.parse(t.ts || 0)) t.ts = it.updated;
    map.set(it.key, t);
  }
  // Recent tickets without ia-triage: "nuevo" until the triage picks them up.
  for (const it of jira.fresh || []) {
    if (map.has(it.key)) continue;
    map.set(it.key, { key: it.key, stages: ['nuevo'], stage: 'nuevo', status: 'info', ts: it.created || it.updated, pipeline: 'jira', summary: it.summary, jiraStatus: it.status, labels: it.labels, type: it.type, repo: it.repo });
  }
  return [...map.values()].sort((a, b) => Date.parse(b.ts) - Date.parse(a.ts));
}
// What each ticket is missing, in the order of the pipeline: nuevo → triado → resuelto → spec → pr/implementado, or fallido.
function phaseOf(t, specKeys) {
  const st = t.stage || '';
  // A ticket closed in Jira needs nothing else, whatever the logs say (e.g. test tickets whose branch is never merged).
  if (t.jiraDone) return 'implementado';
  if (/falló/.test(st)) return 'fallido';
  if (st === 'sin frontend') return 'sinfront';
  if (/^implementado/.test(st)) return t.branch && !/sin push/.test(st) ? 'pr' : 'implementado';
  if (specKeys.has(t.key)) return 'spec';
  if (st === 'dudas resueltas' || (t.labels || []).includes('ia-dudas-resueltas')) return 'resuelto';
  if (st === 'nuevo') return 'nuevo';
  return 'triado';
}

// ---------------------------------------------------------------- automation (scheduled task + autoimpl flag)
const TASK_PATH = '\\Stratis\\'; const TASK_NAME = 'Stratis Triage';
const AUTOIMPL_DIR = path.join(LOCAL, 'stratis-autoimpl');
const AUTOIMPL_FLAG = path.join(AUTOIMPL_DIR, 'enabled');
const AUTOIMPL_PAUSED = path.join(AUTOIMPL_DIR, 'enabled.paused');
const ACTIONS_LOG = path.join(OFFICE_DIR, 'automation-actions.log');
const REGISTER_SCRIPT = path.join(ROOT, 'scripts', 'triage', 'Register-TriageTask.ps1');
const task = { state: 'desconocido', next: null, last: null, lastResult: null, at: null };
// Fixed command strings only: no user input ever reaches PowerShell.
const PS_TASK_INFO = `$t = Get-ScheduledTask -TaskPath '${TASK_PATH}' -TaskName '${TASK_NAME}' -ErrorAction SilentlyContinue; ` +
  "if (-not $t) { '{\"missing\":true}' } else { $i = $t | Get-ScheduledTaskInfo; " +
  "$f = { param($d) if ($d -and $d.Year -gt 2000) { $d.ToString('o') } else { $null } }; " +
  "[pscustomobject]@{ state = [string]$t.State; next = (& $f $i.NextRunTime); last = (& $f $i.LastRunTime); result = $i.LastTaskResult } | ConvertTo-Json -Compress }";
const PS_TASK_SET = {
  pause: `Disable-ScheduledTask -TaskPath '${TASK_PATH}' -TaskName '${TASK_NAME}' -ErrorAction Stop | Out-Null`,
  resume: `Enable-ScheduledTask -TaskPath '${TASK_PATH}' -TaskName '${TASK_NAME}' -ErrorAction Stop | Out-Null`,
};
const runPs = (cmd) => new Promise((resolve) => {
  execFile('powershell.exe', ['-NoProfile', '-NonInteractive', '-Command', cmd], { windowsHide: true, timeout: 30000 }, (err, stdout, stderr) => {
    resolve({ ok: !err, out: String(stdout || ''), err: String(stderr || (err && err.message) || '') });
  });
});
const TASK_RESULT = { 0: 'ok', 267009: 'en curso', 267011: 'nunca corrió', 267014: 'detenido' };
async function pollTask() {
  if (process.platform !== 'win32') { Object.assign(task, { state: 'no disponible', at: iso(new Date()) }); return; }
  const r = await runPs(PS_TASK_INFO);
  try {
    const o = JSON.parse(r.out.trim());
    if (o.missing) Object.assign(task, { state: 'sin registrar', next: null, last: null, lastResult: null });
    else Object.assign(task, { state: o.state, next: o.next ? iso(new Date(o.next)) : null, last: o.last ? iso(new Date(o.last)) : null, lastResult: TASK_RESULT[o.result] || `código ${o.result}` });
  } catch { Object.assign(task, { state: 'desconocido' }); }
  task.at = iso(new Date());
}
function scheduleInfo() {
  const reg = readText(REGISTER_SCRIPT) || ''; const poll = readText(POLL_SCRIPT) || '';
  const num = (src, name, def) => { const m = new RegExp(`\\[int\\]\\$${name}\\s*=\\s*(\\d+)`).exec(src); return m ? Number(m[1]) : def; };
  const at = /\[string\]\$StartAt\s*=\s*'(\d{1,2}:\d{2})'/.exec(reg);
  return { intervalMin: num(reg, 'IntervalMinutes', 10), startAt: at ? at[1] : '08:00', startHour: num(poll, 'StartHour', 8), endHour: num(poll, 'EndHour', 18), days: 'L–V' };
}
function readLastAction() {
  const text = readText(ACTIONS_LOG); if (!text) return null;
  const last = text.trim().split(/\r?\n/).pop();
  try { return JSON.parse(last); } catch { return null; }
}
function lastActionFor(target) {
  const text = readText(ACTIONS_LOG); if (!text) return null;
  const lines = text.trim().split(/\r?\n/).reverse();
  for (const l of lines) { try { const o = JSON.parse(l); if (o.target === target && o.result === 'ok') return o; } catch { /* skip */ } }
  return null;
}
function logAction(target, action, result, error) {
  try { fs.mkdirSync(OFFICE_DIR, { recursive: true }); fs.appendFileSync(ACTIONS_LOG, JSON.stringify({ ts: iso(new Date()), target, action, result, error: error || undefined }) + '\n'); } catch { /* best effort */ }
}
function autoimplState() {
  const enabled = fs.existsSync(AUTOIMPL_FLAG);
  return { enabled, paused: !enabled && fs.existsSync(AUTOIMPL_PAUSED) };
}
async function setAutomation(target, action) {
  if (target === 'triage') {
    if (process.platform !== 'win32') return { ok: false, error: 'solo en Windows' };
    const r = await runPs(PS_TASK_SET[action]);
    await pollTask();
    if (!r.ok) return { ok: false, error: /acceso|access/i.test(r.err) ? 'acceso denegado' : sanitize(r.err.split(/\r?\n/).find((l) => l.trim()) || 'no se pudo cambiar la tarea').slice(0, 160) };
    return { ok: true };
  }
  // autoimpl: rename the flag; never delete it.
  try {
    if (action === 'pause') {
      if (fs.existsSync(AUTOIMPL_FLAG)) { if (fs.existsSync(AUTOIMPL_PAUSED)) fs.unlinkSync(AUTOIMPL_PAUSED); fs.renameSync(AUTOIMPL_FLAG, AUTOIMPL_PAUSED); }
    } else if (!fs.existsSync(AUTOIMPL_FLAG)) {
      if (fs.existsSync(AUTOIMPL_PAUSED)) fs.renameSync(AUTOIMPL_PAUSED, AUTOIMPL_FLAG);
      else { fs.mkdirSync(AUTOIMPL_DIR, { recursive: true }); fs.writeFileSync(AUTOIMPL_FLAG, ''); }
    }
    return { ok: true };
  } catch (e) { return { ok: false, error: e && e.code === 'EPERM' ? 'acceso denegado' : 'no se pudo renombrar el archivo' }; }
}

function getSummary() {
  const { archives, events, active } = getRuns();
  const state = readJson(path.join(TRIAGE_DIR, 'state.json'));
  const { live, feed } = buildLive();
  // Session events are frequent; keep their own quota so triage/AutoImpl history is not pushed out.
  const all = [...events.slice(0, 60), ...[...feed].sort((a, b) => Date.parse(b.ts) - Date.parse(a.ts)).slice(0, 40)].sort((a, b) => Date.parse(b.ts) - Date.parse(a.ts));
  const sp = jira.state === 'ok' ? jira.sprint : null;
  const scopeOf = (...keys) => { if (!sp) return null; let best = null; for (const k of keys) { const t = k && sp.keys[k]; if (t && (!best || SCOPE_RANK[t] > SCOPE_RANK[best])) best = t; } return best || 'fuera'; };
  const parentOf = {};
  for (const it of [...jira.issues, ...(jira.fresh || [])]) if (it.parent) parentOf[it.key] = it.parent;
  const specs = getSpecs().map((s) => {
    const js = s.jira && jira.specStatus[s.jira];
    return { ...s, jiraStatus: js ? js.status : null, scope: scopeOf(s.jira, js && js.parent, s.parentKey) };
  });
  const specKeys = new Set(specs.map((s) => s.jira).filter(Boolean));
  const tks = mergeJira(tickets(events)).map((t) => ({ ...t, phase: phaseOf(t, specKeys), scope: scopeOf(t.key, parentOf[t.key]) }));
  const count = (list, ok) => list.filter((x) => ok.includes(x.scope)).length;
  const sprintInfo = sp ? {
    state: 'ok', current: sp.current, previous: sp.previous, at: sp.at, size: Object.keys(sp.keys).length,
    tickets: { total: tks.length, scope: count(tks, ['actual', 'anterior', 'fix']), actual: count(tks, ['actual']) },
    specs: { total: specs.length, scope: count(specs, ['actual', 'anterior', 'fix']), actual: count(specs, ['actual']) },
  } : { state: 'off', reason: jira.state === 'ok' ? 'sin datos de sprint' : 'Jira sin conexión' };
  const daily = state ? { date: state.date || null, count: state.dailyCount ?? null } : null;
  const sched = scheduleInfo();
  return {
    generatedAt: iso(new Date()), source: 'real', jiraUrl: jiraBase(),
    counters: counters(events), events: all, tickets: tks, active,
    cycleRunning: fs.existsSync(path.join(TRIAGE_DIR, 'poll.lock')),
    daily, autoimplRuns: archives, specs, live,
    jira: { state: jira.state, reason: jira.reason, at: jira.at, count: jira.issues.length, fresh: (jira.fresh || []).length },
    sprint: sprintInfo,
    automation: {
      triage: { ...task, schedule: sched, lastAction: lastActionFor('triage') },
      autoimpl: { ...autoimplState(), lastAction: lastActionFor('autoimpl') },
      dailyCap: Number((/\[int\]\$DailyCap\s*=\s*(\d+)/.exec(readText(POLL_SCRIPT) || '') || [0, 10])[1]),
      lastAction: readLastAction(),
    },
  };
}
// PR text of the latest successful AutoImpl run of a key (result.json). Links are kept; local paths and emails are not.
function getPr(key) {
  const dirs = listDir(AUTOIMPL_RUNS).filter((d) => d.isDirectory() && d.name.startsWith(key + '-') && /^SED-\d+-\d{14}$/.test(d.name)).map((d) => d.name).sort().reverse();
  for (const d of dirs) {
    const run = readJson(path.join(AUTOIMPL_RUNS, d, 'run.json'));
    const res = readJson(path.join(AUTOIMPL_RUNS, d, 'result.json'));
    if (!res || !res.prTitle || (run && run.result !== 'ok')) continue;
    const clean = (s) => String(s || '').replace(/[A-Za-z]:\\[^\s'"`]*/g, '[ruta local]').replace(/[\w.+-]+@[\w-]+\.[\w.]+/g, '[correo]');
    return { key, branch: (run && run.branch) || null, title: clean(res.prTitle), description: clean(res.prDescription) };
  }
  return null;
}

const TYPES = { '.html': 'text/html; charset=utf-8', '.js': 'text/javascript; charset=utf-8', '.css': 'text/css; charset=utf-8', '.json': 'application/json', '.svg': 'image/svg+xml', '.png': 'image/png', '.ico': 'image/x-icon' };
function send(res, code, body, type) {
  res.writeHead(code, { 'Content-Type': type, 'Cache-Control': 'no-store', 'X-Content-Type-Options': 'nosniff' });
  res.end(body);
}
const sendJson = (res, obj) => send(res, 200, JSON.stringify(obj), 'application/json; charset=utf-8');

const konsole = createConsole({ root: ROOT, port: PORT, stateDir: OFFICE_DIR });
const ORIGIN = `http://${HOST}:${PORT}`;
const myday = createMyDay({ authorized: konsole.authorized, readBody: konsole.readBody });
const library = createLibrary({ authorized: konsole.authorized, readBody: konsole.readBody });

const server = http.createServer(async (req, res) => {
  // Only this exact host/origin (blocks DNS rebinding and cross-site calls).
  if (req.headers.host !== `${HOST}:${PORT}`) return send(res, 403, 'Host no permitido', 'text/plain; charset=utf-8');
  if (req.headers.origin && req.headers.origin !== ORIGIN) return send(res, 403, 'Origen no permitido', 'text/plain; charset=utf-8');
  let url;
  try { url = new URL(req.url, ORIGIN); } catch { return send(res, 400, 'Bad request', 'text/plain'); }
  if (url.pathname.startsWith('/api/console/')) { await konsole.handle(req, res, url); return; }
  if (url.pathname === '/api/myday' || url.pathname.startsWith('/api/myday/')) { await myday.handle(req, res, url); return; }
  if (url.pathname === '/api/library' || url.pathname.startsWith('/api/library/')) { await library.handle(req, res, url); return; }
  if (url.pathname === '/api/automation') {
    // Same protection as the Consola: token + host/origin checks above. Only two targets and two fixed actions.
    const reply = (code, obj) => send(res, code, JSON.stringify(obj), 'application/json; charset=utf-8');
    if (req.method !== 'POST') return reply(405, { error: 'Usa POST.' });
    if (!konsole.authorized(req)) return reply(403, { error: 'Falta el token de la consola. Abre la URL que imprimió el servidor.' });
    let b; try { b = await konsole.readBody(req); } catch { return reply(400, { error: 'Solicitud inválida.' }); }
    const target = b && b.target; const action = b && b.action;
    if (!['triage', 'autoimpl'].includes(target) || !['pause', 'resume'].includes(action)) return reply(400, { error: 'Acción no permitida.' });
    const r = await setAutomation(target, action);
    logAction(target, action, r.ok ? 'ok' : 'error', r.error);
    return reply(r.ok ? 200 : 500, r.ok ? { ok: true, automation: getSummary().automation } : { error: r.error });
  }
  if (req.method !== 'GET' && req.method !== 'HEAD') return send(res, 405, 'Solo lectura', 'text/plain; charset=utf-8');
  const p = decodeURIComponent(url.pathname);
  try {
    if (p === '/api/summary') return sendJson(res, getSummary());
    if (p === '/api/pr') {
      const key = String(url.searchParams.get('key') || '');
      if (!/^SED-\d{1,6}$/.test(key)) return send(res, 400, JSON.stringify({ error: 'Clave inválida.' }), 'application/json; charset=utf-8');
      const pr = getPr(key);
      return pr ? sendJson(res, pr) : send(res, 404, JSON.stringify({ error: 'No hay texto de PR para ' + key }), 'application/json; charset=utf-8');
    }
    if (p === '/api/specs') return sendJson(res, { generatedAt: iso(new Date()), specs: getSpecs() });
    if (p === '/api/runs') {
      const { events, archives, active } = getRuns();
      return sendJson(res, { generatedAt: iso(new Date()), active, triage: events.filter((e) => e.pipeline === 'triage'), autoimpl: events.filter((e) => e.pipeline === 'autoimpl'), autoimplArchives: archives });
    }
  } catch (err) {
    return send(res, 500, JSON.stringify({ error: String(err && err.message) }), 'application/json');
  }
  const file = path.normalize(path.join(PUBLIC, p === '/' ? 'index.html' : p));
  if (!file.startsWith(PUBLIC + path.sep)) return send(res, 403, 'Forbidden', 'text/plain');
  fs.readFile(file, (err, buf) => {
    if (err) return send(res, 404, 'No encontrado', 'text/plain; charset=utf-8');
    send(res, 200, buf, TYPES[path.extname(file).toLowerCase()] || 'application/octet-stream');
  });
});

pollJira(); setInterval(pollJira, JIRA_EVERY_MS).unref();
pollTask(); setInterval(pollTask, 60000).unref();
setTimeout(() => { prefetchBooks(); }, 5000).unref(); // bookshelf: download the catalog once, in the background

server.listen(PORT, HOST, () => {
  console.log(`Adrian's Office en ${ORIGIN}  (solo local; Ctrl+C para salir)`);
  console.log(`Workspace de Stratis: ${STRATIS_WORKSPACE || '(no encontrado: los datos de Stratis saldrán vacíos)'}`);
  console.log(`Abre esta URL (incluye el token de la consola, válido mientras este proceso siga vivo):`);
  console.log(`  ${ORIGIN}/?k=${konsole.token}`);
  if (!konsole.claudeBin) console.log('Aviso: no se encontró el CLI de claude; la Consola no podrá iniciar conversaciones.');
});
for (const sig of ['SIGINT', 'SIGTERM']) process.on(sig, () => { konsole.shutdown(); process.exit(0); });
