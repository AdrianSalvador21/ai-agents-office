// Stratis "Trabajo": every ticket and its plan are one journey of 6 steps, grouped by whose turn it is.
// Pure functions over /api/summary (tickets + specs + active runs).
import type { Scope, Spec, Summary, Ticket } from '@office/core';

export const STEPS = ['Llegó', 'Investigado', 'Dudas resueltas', 'Plan escrito', 'Código', 'Revisión y pruebas'];
export const STEP_DONE = [
  'Está registrado en Jira.',
  'Nora lo investigó y dejó su análisis en Jira.',
  'Las dudas tienen respuesta.',
  'Hay un plan escrito.',
  'El código está listo en una rama.',
  'Revisado y probado.',
];
export const STEP_LATER = [
  '', 'Nora lo investigará en su próxima ronda.', 'Quien lo reportó responde las dudas.',
  'Se escribe el plan técnico con Sofía.', 'Leo (o Bruno, si es chico) lo programa.', 'El PR se revisa y QA lo prueba.',
];
export type GroupId = 'tuyo' | 'solos' | 'esperando' | 'recien' | 'sinfront' | 'terminado';
export const GROUPS: { id: GroupId; title: string; fold?: string }[] = [
  { id: 'tuyo', title: 'Te toca a ti' },
  { id: 'solos', title: 'Avanzando solos' },
  { id: 'esperando', title: 'Esperando a alguien más' },
  { id: 'recien', title: 'Recién llegados', fold: 'Nora los investiga sola en su próxima ronda.' },
  { id: 'sinfront', title: 'Sin frontend', fold: 'Nora solo los marcó: no tocan ningún frontend.' },
  { id: 'terminado', title: 'Terminados', fold: '' },
];

export interface WorkAction { label: string; act: 'open' | 'console' | 'pr' | 'view' | 'meeting' | 'session' | 'run'; arg: string }
export interface WorkItem {
  key: string;
  t: Ticket | null;
  s: Spec | null;
  summary: string;
  scope: Scope;
  ts: string | null;
  jiraStatus: string | null;
  type: string | null;
  repo: string | null;
  group: GroupId;
  /** Index of the current step (0–5); 6 = finished. */
  cur: number;
  fail: boolean;
  text: string;
  title?: string;
  action: WorkAction | null;
  prio: number;
  chars: string;
}

const DONE_JIRA = /finaliz|done|cerrad|terminad/i;
// Jira says it is already with QA (or on its way): nothing left for the developer but waiting.
const QA_JIRA = /prueba|testing|ready to deploy|ready for/i;

function classify(it: { key: string; t: Ticket | null; s: Spec | null }, data: Summary): WorkItem {
  const t = it.t; const s = it.s; const key = it.key;
  const base = {
    ...it,
    summary: String((t && t.summary) || (s && s.title) || '').replace(/^\[[^\]]+\]\s*-?\s*/, ''),
    scope: (t && t.scope) || (s && s.scope) || null,
    ts: [t && t.ts, s && s.mtime].filter(Boolean).sort().pop() || null,
    jiraStatus: (t && t.jiraStatus) || (s && s.jiraStatus) || null,
    type: (t && t.type) || null,
    repo: (t && t.repo) || (s && s.discipline) || null,
  };
  const set = (o: Partial<WorkItem> & Pick<WorkItem, 'group' | 'cur' | 'text'>): WorkItem =>
    ({ ...base, fail: false, action: null, prio: 9, chars: 'triage', ...o } as WorkItem);
  const active = (data.active || []).find((a) => a.key === key);
  if ((t && t.jiraDone) || (base.jiraStatus && DONE_JIRA.test(base.jiraStatus)) || (s && s.status === 'Obsolete')) {
    return set({ group: 'terminado', cur: 6, text: s && s.status === 'Obsolete' ? 'El plan quedó obsoleto.' : 'Terminado.' });
  }
  if (active) {
    return active.pipeline === 'triage'
      ? set({ group: 'solos', cur: 1, text: 'Nora lo está investigando ahora.' })
      : set({ group: 'solos', cur: 4, text: 'Bruno lo está programando ahora.', chars: 'autoimpl' });
  }
  if (t && t.phase === 'fallido') {
    return /triage/.test(t.stage || '')
      ? set({ group: 'tuyo', cur: 1, fail: true, prio: 0, title: 'La investigación de un ticket falló', text: 'La investigación automática no terminó.', action: { label: 'Investigar de nuevo', act: 'console', arg: 'triage:' + key } })
      : set({ group: 'tuyo', cur: 4, fail: true, prio: 0, chars: 'autoimpl', title: 'Un ticket no se pudo programar solo', text: 'Bruno intentó programarlo, pero no pasó las pruebas o el build. No se subió nada.', action: { label: 'Ver qué pasó', act: 'open', arg: key } });
  }
  if (base.jiraStatus && QA_JIRA.test(base.jiraStatus) && !(t && t.phase === 'pr')) {
    return set({ group: 'esperando', cur: 5, text: `Está con QA (en Jira: ${base.jiraStatus}).` });
  }
  if (t && t.phase === 'pr') {
    return set({ group: 'tuyo', cur: 5, prio: 1, chars: 'autoimpl', title: 'Una rama está lista para PR', text: 'El código está listo en una rama: copia el texto y abre el PR.', action: { label: 'Copiar texto del PR', act: 'pr', arg: key } });
  }
  if (s) {
    if (s.status === 'Draft') return set({ group: 'tuyo', cur: 3, prio: 3, chars: 'specwriter', title: 'Un plan espera tu aprobación', text: 'El plan está en borrador: revísalo y apruébalo con Sofía.', action: { label: 'Revisar el plan', act: 'console', arg: 'specwriter:' + key } });
    if (s.status === 'Approved' || s.status === 'In review') {
      const v = s.validation; const c = s.criteria;
      const half = (v && v.warn + v.fail > 0) || (c && c.done > 0 && c.done < c.total);
      return set({
        group: 'tuyo', cur: 4, prio: 4, chars: 'specwriter', title: half ? 'Una programación va a medias' : 'Un plan aprobado espera programarse',
        text: half ? `La programación va a medias (${s.progress}).` : 'El plan está aprobado: falta programarlo.',
        action: { label: half ? 'Seguir con Leo' : 'Programar con Leo', act: 'console', arg: 'implementer:' + key },
      });
    }
    if (s.status === 'Implemented') return set({ group: 'esperando', cur: 5, text: `El código está listo; falta la revisión y las pruebas${base.jiraStatus ? ` (en Jira: ${base.jiraStatus})` : ''}.` });
  }
  if (t) {
    if (t.phase === 'implementado') return set({ group: 'esperando', cur: 5, chars: 'autoimpl', text: 'El código está listo; falta la revisión y las pruebas.' });
    if (t.phase === 'resuelto') return set({ group: 'tuyo', cur: 3, prio: 2, title: 'Ya respondieron las dudas de un ticket', text: 'Ya respondieron las dudas: falta escribir el plan.', action: { label: 'Escribir el plan', act: 'console', arg: 'sprint:' + key } });
    if (t.phase === 'sinfront') return set({ group: 'sinfront', cur: 1, text: 'No toca ningún frontend: Nora no lo investigó.' });
    if (t.phase === 'triado') return set({ group: 'esperando', cur: 2, text: 'Nora dejó dudas a quien lo reportó; aún no responden.' });
    if (t.phase === 'nuevo') return set({ group: 'recien', cur: 1, text: 'Nora lo investiga en su próxima ronda.' });
  }
  return set({ group: 'recien', cur: 1, text: 'Todavía no tiene avance.' });
}

/** Tickets and specs merged by Jira key, each classified into its journey step and group. */
export function workItems(data: Summary | null): WorkItem[] {
  if (!data) return [];
  const map = new Map<string, { key: string; t: Ticket | null; s: Spec | null }>();
  for (const t of data.tickets || []) map.set(t.key, { key: t.key, t, s: null });
  for (const s of data.specs || []) {
    const k = s.jira || s.key;
    if (!/^SED-\d+$/.test(k || '')) continue;
    const it = map.get(k) || { key: k, t: null, s: null };
    if (!it.s || Date.parse(s.mtime) > Date.parse(it.s.mtime)) it.s = s;
    map.set(k, it);
  }
  return [...map.values()].map((it) => classify(it, data));
}

export const stepLabel = (w: WorkItem): string => (w.cur >= 6 ? 'Terminado' : `Paso ${w.cur + 1} · ${STEPS[w.cur]}`);
