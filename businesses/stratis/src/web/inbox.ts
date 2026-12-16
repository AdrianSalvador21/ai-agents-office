// v2 "Te necesita" and "Tablero": pure functions over /api/summary, the console threads and /api/v2/state.
// The inbox lists everything that waits for a person; the board puts every ticket in its phase column.
import type { ConsoleThread, Run, SessionInfo, Summary, UsageSnapshot, V2State } from '@office/core';
import { workItems, type WorkAction, type WorkItem } from './work.ts';

export type Tone = 'action' | 'fail' | 'neutral';
export type InboxKind = 'pregunta' | 'decision' | 'fallo' | 'pr' | 'plan' | 'implementar' | 'sin-senal' | 'limite';
export interface InboxItem {
  id: string;
  key: string | null;
  kind: InboxKind;
  tone: Tone;
  title: string;
  text: string;
  /** Small line above the title: key · step · when. */
  meta: string;
  ts: string | null;
  action: WorkAction | null;
  /** Sort order inside the same tone (lower first). */
  prio: number;
}

/** What each console character does, in plain words (v2 does not use the office's character names). */
export const CHAR_LABEL: Record<string, string> = {
  planner: 'Mi día', sprint: 'Sprint', specwriter: 'Spec', taskwriter: 'Nuevo ticket', implementer: 'Implementación',
  ecosystem: 'Impacto en el ecosistema', qamatrix: 'Matriz de QA', qaauto: 'Automatización de QA', hours: 'Horas', triage: 'Triage',
};

const STEP_NAME: Record<string, string> = {
  enrich: 'enrich', plan: 'plan', critico: 'crítico', implement: 'implement', integrador: 'integrador',
  'code-review': 'code-review', qa: 'qa', release: 'release',
};

// The office speaks through characters (Nora, Bruno, Leo, Sofía, Karen); v2 speaks about steps.
const NAMES: [RegExp, string][] = [
  [/\s*\(o Bruno, si es chico\)/g, ''], [/ con (Leo|Sofía|Nora|Bruno|Karen)\b/g, ''],
  [/\bNora\b/g, 'El triage'], [/\bBruno\b/g, 'AutoImpl'], [/\bLeo\b/g, 'El implementador'], [/\bSofía\b/g, 'El spec'], [/\bKaren\b/g, 'Mi día'],
];
export function plain(s: string): string {
  let out = String(s || '');
  for (const [re, to] of NAMES) out = out.replace(re, to);
  return out;
}
const plainAction = (a: WorkAction | null): WorkAction | null => (a ? { ...a, label: plain(a.label) } : null);

function fromWork(w: WorkItem): InboxItem {
  const act = w.action ? w.action.act : null;
  const kind: InboxKind = w.fail ? 'fallo' : act === 'pr' ? 'pr' : w.cur === 3 ? 'plan' : w.cur === 4 ? 'implementar' : 'decision';
  const title = plain(w.title || w.text);
  const detail = w.title && plain(w.text) !== title ? plain(w.text) : '';
  return {
    id: 'w:' + w.key, key: w.key, kind, tone: w.fail ? 'fail' : 'action',
    // The ticket's name is what you recognize; what happened goes above it, the detail below.
    title: w.summary || title, text: w.summary ? plain(w.text) : detail,
    meta: [w.key, STEP_OF[w.cur]].filter(Boolean).join(' · '),
    ts: w.ts, action: plainAction(w.action), prio: w.prio,
  };
}
const STEP_OF = ['Llegó', 'Investigar', 'Dudas', 'Plan', 'Implementación', 'Verificación', 'Terminado'];

function fromThread(t: ConsoleThread): InboxItem {
  const who = CHAR_LABEL[t.char] || t.skill;
  return {
    id: 't:' + t.id, key: /^SED-\d+$/.test(t.arg) ? t.arg : null, kind: 'pregunta', tone: 'action',
    title: `${who} espera tu respuesta`, text: t.note || (t.arg ? `Conversación sobre ${t.arg}` : 'Conversación abierta'),
    meta: [who, t.arg].filter(Boolean).join(' · '), ts: t.updated,
    action: { label: 'Responder', act: 'console', arg: t.char + (t.arg ? ':' + t.arg : '') }, prio: 1,
  };
}

const MODE_LABEL: Record<SessionInfo['mode'], string> = { idea: 'Idea', ticket: 'Ticket', spec: 'Spec', pregunta: 'Pregunta' };
function fromSession(s: SessionInfo): InboxItem | null {
  if (s.source !== 'app') return null;
  const meta = [s.key, MODE_LABEL[s.mode]].filter(Boolean).join(' · ');
  const action: WorkAction = { label: 'Abrir la sesión', act: 'session', arg: s.id };
  if (s.status === 'waiting') return { id: 's:' + s.id, key: s.key, kind: 'pregunta', tone: 'action', title: s.title, text: 'Claude espera tu respuesta.', meta, ts: s.updatedAt, action, prio: 1 };
  if (s.status === 'error') return { id: 's:' + s.id, key: s.key, kind: 'fallo', tone: 'fail', title: s.title, text: s.note || 'La sesión terminó con error.', meta, ts: s.updatedAt, action, prio: 2 };
  return null;
}

function fromRun(r: Run): InboxItem | null {
  const meta = [r.key, r.step ? STEP_NAME[r.step] : null, r.iteration > 1 ? `vuelta ${r.iteration}` : null].filter(Boolean).join(' · ');
  if (r.state === 'awaiting') {
    return { id: 'r:' + r.id, key: r.key, kind: 'decision', tone: 'action', title: r.reason || 'La corrida espera tu decisión', text: '', meta, ts: r.updatedAt,
      action: { label: 'Abrir la sesión', act: 'open', arg: r.key }, prio: 0 };
  }
  if (r.state === 'stale') {
    return { id: 'r:' + r.id, key: r.key, kind: 'sin-senal', tone: 'neutral', title: `La máquina ${r.machine} dejó de responder`, text: 'La corrida quedó a medias.', meta, ts: r.heartbeatAt || r.updatedAt,
      action: { label: 'Reanudar', act: 'open', arg: r.key }, prio: 5 };
  }
  if (r.state === 'paused') {
    return { id: 'r:' + r.id, key: r.key, kind: 'limite', tone: 'neutral', title: 'Corrida pausada', text: r.reason || '', meta, ts: r.updatedAt,
      action: { label: 'Reanudar', act: 'open', arg: r.key }, prio: 6 };
  }
  if (r.state === 'failed') {
    return { id: 'r:' + r.id, key: r.key, kind: 'fallo', tone: 'fail', title: 'La corrida falló', text: r.reason || '', meta, ts: r.updatedAt,
      action: { label: 'Ver qué pasó', act: 'open', arg: r.key }, prio: 0 };
  }
  return null;
}

function fromUsage(u: UsageSnapshot | null, threshold: number): InboxItem | null {
  if (!u || !u.fiveHour || u.fiveHour.pct < threshold) return null;
  const pct = Math.round(u.fiveHour.pct * 100);
  return {
    id: 'u:five', key: null, kind: 'limite', tone: 'neutral', title: `Tu plan va en ${pct}% de la ventana de 5 h`,
    text: 'Las corridas automáticas esperan a que se reinicie la ventana.', meta: 'Uso del plan', ts: u.ts, action: { label: 'Ver uso', act: 'view', arg: 'uso' }, prio: 7,
  };
}

const TONE_ORDER: Record<Tone, number> = { fail: 0, action: 1, neutral: 2 };

export function inboxItems(data: Summary | null, threads: ConsoleThread[], v2: V2State | null, opts: { usageThreshold?: number } = {}): InboxItem[] {
  const out: InboxItem[] = [];
  const runKeys = new Set((v2 ? v2.runs : []).filter((r) => !['done', 'cancelled'].includes(r.state)).map((r) => r.key));
  for (const w of workItems(data)) {
    if (w.group !== 'tuyo') continue;
    if (w.scope === 'fuera' && !w.fail) continue;
    if (runKeys.has(w.key)) continue; // a v2 run of the same ticket speaks for it
    out.push(fromWork(w));
  }
  for (const t of threads) if (t.status === 'waiting') out.push(fromThread(t));
  for (const r of v2 ? v2.runs : []) { const it = fromRun(r); if (it) out.push(it); }
  for (const se of v2 && v2.sessions ? v2.sessions : []) { const it = fromSession(se); if (it) out.push(it); }
  const u = fromUsage(v2 ? v2.usage : null, opts.usageThreshold ?? 0.8);
  if (u) out.push(u);
  return out.sort((a, b) => TONE_ORDER[a.tone] - TONE_ORDER[b.tone] || a.prio - b.prio || Date.parse(b.ts || '') - Date.parse(a.ts || ''));
}

// ---------------------------------------------------------------- board
export type ColumnId = 'investigar' | 'plan' | 'implementacion' | 'verificacion' | 'terminado';
export const COLUMNS: { id: ColumnId; title: string; steps: number[] }[] = [
  { id: 'investigar', title: 'Investigar', steps: [0, 1, 2] },
  { id: 'plan', title: 'Plan', steps: [3] },
  { id: 'implementacion', title: 'Implementación', steps: [4] },
  { id: 'verificacion', title: 'Verificación', steps: [5] },
  { id: 'terminado', title: 'Terminado', steps: [6] },
];
export type CardTone = 'action' | 'fail' | 'running' | 'waiting' | 'idle';
export interface BoardCard { key: string; summary: string; repo: string | null; jiraStatus: string | null; tone: CardTone; state: string; scope: WorkItem['scope']; ts: string | null }
export interface BoardColumn { id: ColumnId; title: string; cards: BoardCard[] }

const toneOf = (w: WorkItem): CardTone =>
  w.fail ? 'fail' : w.group === 'tuyo' ? 'action' : w.group === 'solos' ? 'running' : w.group === 'esperando' ? 'waiting' : 'idle';

export function boardColumns(data: Summary | null, filter: { scope?: 'actual' | 'todo'; query?: string } = {}): BoardColumn[] {
  const q = (filter.query || '').trim().toLowerCase();
  const items = workItems(data).filter((w) => {
    if (w.group === 'sinfront') return false;
    if (filter.scope !== 'todo' && w.scope && w.scope === 'fuera') return false;
    if (q && !(w.key.toLowerCase().includes(q) || (w.summary || '').toLowerCase().includes(q))) return false;
    return true;
  });
  return COLUMNS.map((c) => ({
    id: c.id, title: c.title,
    cards: items.filter((w) => c.steps.includes(w.cur)).map((w) => ({
      key: w.key, summary: w.summary, repo: w.repo, jiraStatus: w.jiraStatus, tone: toneOf(w), state: plain(w.title || w.text), scope: w.scope, ts: w.ts,
    })).sort((a, b) => (a.tone === 'fail' ? -1 : 0) - (b.tone === 'fail' ? -1 : 0) || Date.parse(b.ts || '') - Date.parse(a.ts || '')),
  }));
}
