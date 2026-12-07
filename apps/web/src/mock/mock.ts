// Example data shaped like /api/summary (built from the real log formats) and a simulator that animates it.
// Used with ?mock=1 and as a fallback when the runner does not answer.
import type { Summary } from '@office/core';

const MIN = 60 * 1000;

function iso(d: Date): string {
  const p = (n: number) => String(n).padStart(2, '0');
  const off = -d.getTimezoneOffset(); const s = off >= 0 ? '+' : '-';
  return `${d.getFullYear()}-${p(d.getMonth() + 1)}-${p(d.getDate())}T${p(d.getHours())}:${p(d.getMinutes())}:${p(d.getSeconds())}${s}${p(Math.floor(Math.abs(off) / 60))}:${p(Math.abs(off) % 60)}`;
}
const ago = (now: number, m: number): string => iso(new Date(now - m * MIN));

function triageRun(ts: string, key: string, result: string, kind: string, extra?: any): any {
  const map: Record<string, [string, string]> = {
    TRIAGE_OK: ['ok', 'Triage completado'], TRIAGE_FOLLOWUP: ['ok', 'Seguimiento publicado'],
    TRIAGE_SKIP: ['info', 'Triage omitido'], TRIAGE_FAIL: ['fail', 'Triage falló'],
    auth_error: ['fail', 'Sesión de Claude expirada'], timeout: ['fail', 'Triage excedió el tiempo'],
  };
  const [status, label] = map[result];
  return Object.assign({ ts, pipeline: 'triage', kind: 'run', key, result, status, label,
    detail: kind === 'followup' ? 'seguimiento de respuestas' : 'ticket nuevo', meta: { kind } }, extra || {});
}
function sesEv(ts: string, label: string, detail: string, status: string, chars: string): any { return { ts, pipeline: 'sesiones', kind: 'note', key: null, status, label, detail, meta: {}, chars }; }
function implRun(ts: string, key: string, result: string, meta: any, detail: string): any {
  const map: Record<string, [string, string]> = { ok: ['ok', 'Implementado'], fallido: ['fail', 'Implementación fallida'], 'ok-sin-push': ['info', 'Implementado sin push'] };
  const [status, label] = map[result];
  return { ts, pipeline: 'autoimpl', kind: 'run', key, result, status, label: meta.preliminar ? label + ' (preliminar)' : label, detail, meta };
}

const SPECS: [string, string, string, string, number, string, string | null][] = [
  ['SED-1832', 'workspace', 'Subagentes investigator y reviewer para stratis-spec y triage', 'Implemented', 0, 'Que la lectura pesada y la revisión de los specs y del triage corran en subagentes con contexto propio, mientras las skills siguen conversando con el usuario.', 'Las skills delegan la lectura y la revisión en subagentes y solo reciben conclusiones.'],
  ['SED-1831', 'frontend', 'Año actual en el copyright del footer', 'Draft', 1, 'Mostrar el año actual en el copyright del footer del portal de candidatos.', null],
  ['SED-1825', 'frontend', 'Texto del botón de oportunidades del home', 'Draft', 1, 'Cambiar el texto del botón de la sección de oportunidades del Sitio RH a "Ver todas las vacantes".', null],
  ['SED-1823', 'workspace', 'Implementación automática de fixes y tickets chicos', 'Approved', 2, 'Implementar sin intervención los tickets chicos ya triados, con gate de seguridad, pruebas, build y evidencia antes de subir una rama.', 'Cada ticket elegible termina con una rama revisable y un comentario en Jira, o con ia-impl-fallido sin subir nada.'],
  ['SED-1808', 'workspace', 'Triage automático de tickets nuevos de SED', 'Implemented', 3, 'Investigar cada ticket nuevo de SED y dejar en Jira la intención preliminar, repos probables y dudas para quien lo reportó.', 'Cada ticket nuevo recibe un comentario (ia-triage) con dudas que mencionan al reporter.'],
  ['SED-1804', 'frontend', 'Corregir filas perdidas, estados, conteos y tarjeta de la carga de CVs', 'Implemented', 6, 'Mostrar todas las filas de la carga de CVs con su estado y conteo correctos.', null],
  ['SED-1793', 'frontend', 'Fix: la sesión expirada ya no provoca un ciclo login ↔ /candidatos ni pantalla en blanco', 'Implemented', 9, 'Romper el ciclo entre login y /candidatos cuando la sesión expira.', 'Con la sesión expirada se llega al login una sola vez y, al entrar, se vuelve a la ruta guardada.'],
  ['SED-1712', 'frontend', 'Fix: al abrir una evaluación se muestra su detalle, no el Talent Check Up', 'In review', 12, 'Abrir el detalle de la evaluación seleccionada.', null],
  ['SED-1668', 'backend', 'Conservar los sectores del talento al editar secciones que no los administran', 'Implemented', 15, 'Que editar otra sección del talento no borre sus sectores.', null],
  ['SED-1593', 'backend', 'Seguir y cerrar los resultados de una carga de CVs', 'Approved', 18, 'Consultar el avance de una carga abierta y cerrarla.', 'Consultar todos los ítems de la carga abierta o solo su avance. Después de cerrarla, la siguiente carga inicia vacía.'],
  ['SED-1528', 'backend', 'Manejar errores por falta de créditos de OpenAI al extraer CV desde PDF', 'Implemented', 25, 'Distinguir la cuota agotada de OpenAI en la extracción de CV por PDF.', 'Cuando OpenAI indique cuota agotada, se guarda el mensaje canónico y se conserva fileStatus=PENDING.'],
  ['SED-1237', 'frontend', 'Generate and download candidate/talent CVs in .docx format', 'Obsolete', 60, 'Generar y descargar el CV en .docx.', null],
];
// Extra fields per spec: branch, acceptance criteria [done, total], latest validation [ok, warn, fail] and Jira status.
const SPEC_EXTRA: Record<string, [string | null, [number, number] | null, [number, number, number] | null, string | null]> = {
  'SED-1832': ['feature/SED-1832-investigator-reviewer-subagents', [10, 13], [14, 4, 0], 'Tareas por hacer'],
  'SED-1831': ['fix/SED-1831-show-current-year-footer', [0, 4], null, 'En revisión'],
  'SED-1825': ['feature/SED-1825-home-opportunities-button-text', [0, 3], null, 'En revisión'],
  'SED-1823': ['feature/SED-1823-auto-implement-small-tickets', [9, 12], [9, 3, 0], 'En curso'],
  'SED-1808': ['feature/SED-1808-auto-triage-new-tickets', [21, 21], [21, 0, 0], 'Finalizada'],
  'SED-1804': ['fix/SED-1804-cv-upload-rows-status-card', [9, 9], [16, 0, 0], 'Finalizada'],
  'SED-1793': ['fix/SED-1793-expired-session-login-loop', [11, 12], [12, 1, 0], 'READY TO DEPLOY IN QA'],
  'SED-1712': ['fix/SED-1712-open-evaluation-detail-not-checkup', [6, 6], null, 'READY FOR TESTING'],
  'SED-1668': ['fix/SED-1668-keep-sectors-on-section-edit', [9, 9], [9, 0, 0], 'Finalizada'],
  'SED-1593': [null, [0, 9], null, 'Tareas por hacer'],
  'SED-1528': ['feature/SED-1528-handle-openai-insufficient-quota', [8, 12], [10, 4, 0], 'Finalizada'],
  'SED-1237': ['feature/SED-1237-cv-format-docx', [0, 9], null, 'Finalizada'],
};
// Same rules as specDerived() in server.mjs.
function specDerived(s: any): any {
  const v = s.validation; const c = s.criteria; let progress: string, pct: number;
  if (v) { pct = Math.round((v.ok / v.total) * 100); progress = v.warn + v.fail === 0 ? 'validación completa' : `validación ${v.ok} ✓${v.warn ? ` · ${v.warn} ⚠` : ''}${v.fail ? ` · ${v.fail} ✗` : ''}`; }
  else if (s.status === 'Draft') { progress = 'por aprobar'; pct = 0; }
  else if (c) { progress = `criterios ${c.done}/${c.total}`; pct = Math.round((c.done / c.total) * 100); }
  else { progress = 'sin criterios'; pct = 0; }
  let next: string | null = null;
  if (s.status === 'Draft') next = 'Revisar y aprobar';
  else if (s.status === 'Approved' || s.status === 'In review') next = !v ? 'Implementar' : v.warn + v.fail > 0 || (c && c.done < c.total) ? 'Continuar impl.' : 'Ver validación';
  else if (s.status === 'Implemented') next = v ? 'Ver validación' : null;
  const group = s.status === 'Draft' ? 'borradores' : s.status === 'Implemented' ? 'implementados' : s.status === 'Obsolete' ? 'obsoletos' : 'activos';
  return { progress, pct, next, group };
}

// Jira side (ia-* labels, issue type, repo) and recent tickets the triage has not seen yet.
const JIRA: [string, string, string, string | null, string, string[]][] = [
  ['SED-1836', 'Fix: el filtro de vacantes conserva la búsqueda al volver', 'Error', 'customerview', 'En curso', ['ia-triage', 'ia-repo-customerview', 'ia-impl-fallido']],
  ['SED-1833', '[PRUEBA] Mostrar fecha de última actualización', 'Tarea', 'backoffice', 'Tareas por hacer', ['ia-triage', 'ia-repo-backoffice']],
  ['SED-1831', 'Año actual en el copyright del footer', 'Error', 'webjobboard', 'En revisión', ['ia-triage', 'ia-repo-webjobboard', 'ia-implementado']],
  ['SED-1825', 'Texto del botón de oportunidades del home', 'Tarea', 'rh-site', 'En revisión', ['ia-triage', 'ia-repo-rh-site', 'ia-acotado', 'ia-dudas-resueltas', 'ia-implementado']],
  ['SED-1824', 'Back Office - doble envío del login', 'Error', 'backoffice', 'En revisión', ['ia-triage', 'ia-repo-backoffice', 'ia-implementado']],
  ['SED-1822', 'Back Office - Vacantes - exportar postulantes a Excel', 'Historia', 'backoffice', 'Tareas por hacer', ['ia-triage', 'ia-repo-backoffice', 'ia-dudas-resueltas']],
  ['SED-1820', 'Candidatos - el filtro por sector no respeta la selección', 'Error', 'backoffice', 'Tareas por hacer', ['ia-triage', 'ia-repo-backoffice']],
  ['SED-1819', 'Portal - quitar el banner de mantenimiento', 'Tarea', 'webjobboard', 'Finalizada', ['ia-triage', 'ia-repo-webjobboard', 'ia-implementado']],
  ['SED-1823', 'Implementación automática de fixes y tickets chicos', 'Tech Story', null, 'En curso', ['ia-triage']],
];
const FRESH: [string, string, string, string, number][] = [
  ['SED-1838', 'Texto del footer en el portal', 'Tarea', 'Tareas por hacer', 25],
  ['SED-1837', 'Error al guardar una vacante con salario vacío', 'Error', 'Tareas por hacer', 90],
];
// Sprint scope of each key (as the server tags it): current sprint, previous sprint, Error in the backlog; the rest is "fuera".
const SCOPE: Record<string, string> = {
  'SED-1833': 'actual', 'SED-1822': 'actual', 'SED-1823': 'actual', 'SED-1838': 'actual', 'SED-1834': 'actual',
  'SED-1832': 'actual', 'SED-1712': 'actual', 'SED-1593': 'actual',
  'SED-1825': 'anterior', 'SED-1819': 'anterior', 'SED-1808': 'anterior', 'SED-1804': 'anterior', 'SED-1793': 'anterior',
  'SED-1824': 'fix', 'SED-1820': 'fix', 'SED-1836': 'fix',
};
const automation: any = {
  triage: { state: 'Ready', lastResult: 'ok', lastAction: null },
  autoimpl: { enabled: true, paused: false, lastAction: null },
};
function nextRun(now: number): Date {
  const d = new Date(now); const h = d.getHours(); const wd = d.getDay();
  if (wd >= 1 && wd <= 5 && h >= 8 && h < 18) { d.setMinutes(Math.ceil((d.getMinutes() + 1) / 10) * 10, 0, 0); return d; }
  d.setHours(8, 0, 0, 0); if (h >= 18 || wd === 0 || wd === 6) d.setDate(d.getDate() + 1);
  while (d.getDay() === 0 || d.getDay() === 6) d.setDate(d.getDate() + 1);
  return d;
}

export function build(now?: number): Summary {
  now = now || Date.now();
  const day = 24 * 60;
  const events: any[] = [
    implRun(ago(now, 30), 'SED-1836', 'fallido', { slug: 'customerview', kind: 'fix' }, 'el gate de seguridad rechazó el diff (archivo fuera del alcance)'),
    triageRun(ago(now, 38), 'SED-1836', 'TRIAGE_OK', 'new', { meta: { kind: 'new', durationSec: 102, numTurns: 26, cost: 0.95 } }),
    implRun(ago(now, 50), 'SED-1831', 'ok', { slug: 'webjobboard', kind: 'fix', branch: 'fix/SED-1831-show-current-year-footer', files: 2, lines: 27, testsExit: 0, buildExit: 0, durationMin: 3.3, numTurns: 32, cost: 0.87, evidence: 'public: VERIFY_OK' }, 'El copyright del footer del portal de candidatos muestra el año actual en lugar del año fijo 2022.'),
    implRun(ago(now, 55), 'SED-1825', 'ok', { slug: 'rh-site', kind: 'feature', branch: 'feature/SED-1825-home-opportunities-button-text', files: 2, lines: 12, testsExit: 0, buildExit: 0, durationMin: 3.2, numTurns: 23, cost: 0.51, evidence: 'public: botón verificado' }, 'El botón de la sección de oportunidades del home del Sitio RH ahora dice "Ver todas las vacantes".'),
    triageRun(ago(now, 64), 'SED-1833', 'TRIAGE_OK', 'new', { meta: { kind: 'new', durationSec: 88, numTurns: 21, cost: 0.66 } }),
    triageRun(ago(now, 70), 'SED-1831', 'TRIAGE_OK', 'new', { meta: { kind: 'new', durationSec: 118, numTurns: 30, cost: 1.12 } }),
    implRun(ago(now, 95), 'SED-1824', 'ok', { slug: 'backoffice', kind: 'fix', branch: 'fix/SED-1824-prevent-double-login-submit', files: 2, lines: 84, testsExit: 0, repaired: true, buildExit: 0, durationMin: 7.4, numTurns: 38, cost: 1.61, evidence: 'parcial: capturas del formulario y del botón deshabilitado' }, 'El login del Back Office envía una sola petición aunque se presione varias veces Iniciar sesión.'),
    implRun(ago(now, 140), 'SED-1824', 'fallido', { slug: 'backoffice', kind: 'fix' }, "error del script: error: branch 'fix/SED-1824-prevent-double-login-submit' not found"),
    triageRun(ago(now, 180), 'SED-1825', 'TRIAGE_OK', 'new', { meta: { kind: 'new', durationSec: 97, numTurns: 22, cost: 0.74 } }),
    triageRun(ago(now, 260), 'SED-1822', 'TRIAGE_FOLLOWUP', 'followup', { meta: { kind: 'followup', durationSec: 64, numTurns: 14, cost: 0.41 } }),
    triageRun(ago(now, day + 30), 'SED-1822', 'TRIAGE_OK', 'new', { meta: { kind: 'new', durationSec: 123, numTurns: 31, cost: 1.35 } }),
    triageRun(ago(now, day + 40), 'SED-1820', 'TRIAGE_OK', 'new', { meta: { kind: 'new', durationSec: 124, numTurns: 34, cost: 1.35 } }),
    triageRun(ago(now, day + 49), 'SED-1820', 'auth_error', 'new', { meta: { kind: 'new', durationSec: 0 } }),
    { ts: ago(now, day + 50), pipeline: 'triage', kind: 'note', key: 'SED-1820', status: 'warn', label: 'Cupo diario alcanzado', detail: 'cupo: 0', meta: {} },
    { ts: ago(now, day + 55), pipeline: 'triage', kind: 'note', key: null, status: 'info', label: 'Triage activado', detail: 'desde 12:59', meta: {} },
    implRun(ago(now, day + 300), 'SED-1819', 'ok-sin-push', { slug: 'webjobboard', kind: 'feature', files: 1, lines: 6, testsExit: 0, buildExit: 0, durationMin: 2.4 }, 'Se quitó el banner de mantenimiento del portal.'),
    sesEv(ago(now, 3), 'Subagente stratis-investigator trabajando', 'sesión 7c1e2a90', 'info', 'investigator'),
    sesEv(ago(now, 4), '/stratis-spec en curso', 'sesión 7c1e2a90', 'info', 'specwriter'),
    sesEv(ago(now, 6), 'Sesión iniciada', 'sesión 7c1e2a90 · startup', 'info', ''),
    sesEv(ago(now, 35), 'Subagente stratis-reviewer terminó', 'sesión 3b9d0f41', 'ok', 'reviewer'),
  ];
  const specs = SPECS.map(([key, discipline, title, status, daysAgo, objective, expected], i) => {
    const d = new Date(now - daysAgo * day * MIN);
    const date = `${d.getFullYear()}-${String(d.getMonth() + 1).padStart(2, '0')}-${String(d.getDate()).padStart(2, '0')}`;
    const x = SPEC_EXTRA[key] || [null, null, null, null];
    const sp: any = { key, discipline, folder: `${key}-ejemplo`, path: `features/${discipline}/${key}-ejemplo/spec.md`, title, status,
      statusRaw: status, date, objective, expected, mtime: iso(new Date(now - (i === 0 ? 8 : daysAgo * day + 30) * MIN)), subtask: false,
      jira: key, branch: x[0], criteria: x[1] ? { done: x[1][0], total: x[1][1] } : null,
      validation: x[2] ? { date, ok: x[2][0], warn: x[2][1], fail: x[2][2], total: x[2][0] + x[2][1] + x[2][2] } : null, jiraStatus: x[3] };
    return Object.assign(sp, specDerived(sp));
  });
  const live: any = {
    sessions: [
      { id: '7c1e2a90', kind: 'interactive', dir: 'stratis-workspace', alive: true, started: ago(now, 6), ended: null, last: ago(now, 1), current: { name: 'stratis-spec', since: ago(now, 4) }, agents: [{ agent: 'stratis-investigator', since: ago(now, 3) }] },
      { id: '3b9d0f41', kind: 'pipeline', dir: 'stratis-workspace', alive: false, started: ago(now, 40), ended: ago(now, 33), last: ago(now, 33), current: null, agents: [] },
    ],
    activeAgents: [{ agent: 'stratis-investigator', session: '7c1e2a90', since: ago(now, 3) }],
    activeSkills: [{ skill: 'stratis-spec', session: '7c1e2a90', kind: 'interactive', since: ago(now, 4) }],
    recentAgentStops: [],
  };
  return finalize(<any>{ generatedAt: iso(new Date(now)), source: 'mock', events, specs, active: [], cycleRunning: false,
    daily: { date: iso(new Date(now)).slice(0, 10), count: 4 }, autoimplRuns: [], live,
    jira: { state: 'mock', count: JIRA.length, fresh: FRESH.length, at: iso(new Date(now)) } }, now);
}

// Counters + tickets from events (same rules the server uses), then the Jira merge, phases and automation.
function finalize(s: any, now?: number): Summary {
  now = now || Date.now();
  s.generatedAt = iso(new Date(now));
  const today = new Date(now); today.setHours(0, 0, 0, 0);
  const week = new Date(today); week.setDate(week.getDate() - ((week.getDay() + 6) % 7));
  s.events.sort((a: any, b: any) => Date.parse(b.ts) - Date.parse(a.ts));
  s.counters = {};
  for (const p of ['triage', 'autoimpl']) {
    const runs = s.events.filter((e: any) => e.pipeline === p && e.kind === 'run');
    const wk = runs.filter((e: any) => Date.parse(e.ts) >= week.getTime());
    const td = runs.filter((e: any) => Date.parse(e.ts) >= today.getTime());
    s.counters[p] = {
      today: td.length, todayOk: td.filter((e: any) => e.status === 'ok').length, todayFail: td.filter((e: any) => e.status === 'fail').length,
      week: wk.length, ok: wk.filter((e: any) => e.status === 'ok').length, fail: wk.filter((e: any) => e.status === 'fail').length,
      total: runs.length, lastTs: runs[0] ? runs[0].ts : null, lastLabel: runs[0] ? runs[0].label : null, lastStatus: runs[0] ? runs[0].status : null,
    };
  }
  const tickets = new Map<string, any>();
  for (const e of [...s.events].reverse()) {
    if (!e.key || e.kind !== 'run') continue;
    const t = tickets.get(e.key) || { key: e.key, stages: [] };
    const stage = STAGE[e.result] || e.result;
    t.stage = e.meta && e.meta.preliminar ? stage + ' (preliminar)' : stage; t.status = e.status; t.ts = e.ts; t.pipeline = e.pipeline;
    if (!t.stages.includes(stage)) t.stages.push(stage);
    if (e.pipeline === 'autoimpl') t.branch = e.result === 'ok' && e.meta && e.meta.branch ? e.meta.branch : null;
    if (e.meta && e.meta.slug) t.repo = e.meta.slug;
    tickets.set(e.key, t);
  }
  // Jira labels override the log stage (same as mergeJira in server.mjs), except the simulator's newer log runs.
  const BY_LABEL: [string, string][] = [['ia-impl-fallido', 'implementación falló'], ['ia-implementado', 'implementado'], ['ia-dudas-resueltas', 'dudas resueltas'], ['ia-triage', 'triado']];
  for (const [key, summary, type, repo, status, labels] of JIRA) {
    const t = tickets.get(key) || { key, stages: [], ts: ago(now, 600), pipeline: 'jira' };
    const hit = BY_LABEL.find(([l]) => labels.includes(l));
    if (hit && !t.simulated) { t.stage = hit[1]; if (!t.stages.includes(hit[1])) t.stages.push(hit[1]); }
    Object.assign(t, { summary, type, jiraStatus: status, labels, repo: repo || t.repo });
    tickets.set(key, t);
  }
  for (const [key, summary, type, status, mins] of FRESH) {
    if (!tickets.has(key)) tickets.set(key, { key, stages: ['nuevo'], stage: 'nuevo', status: 'info', ts: ago(now, mins), pipeline: 'jira', summary, type, jiraStatus: status, labels: [] });
  }
  const specKeys = new Set<string>(s.specs.map((x: any) => x.jira));
  s.tickets = [...tickets.values()].map((t: any) => Object.assign(t, { phase: phaseOf(t, specKeys), scope: SCOPE[t.key] || 'fuera' })).sort((a: any, b: any) => Date.parse(b.ts) - Date.parse(a.ts));
  s.specs.forEach((x: any) => { x.scope = SCOPE[x.jira] || 'fuera'; });
  const n = (list: any[], ok: string[]) => list.filter((x: any) => ok.includes(x.scope)).length;
  const DAY = 24 * 60;
  s.sprint = {
    state: 'ok', at: iso(new Date(now)),
    current: { id: 3558, name: 'SED 2026 - Q4 Sprint 7', boardId: 514, state: 'active', start: ago(now, 4 * DAY), end: ago(now, -5 * DAY) },
    previous: { id: 3511, name: 'SED Q4 2026 - Sprint 6', boardId: 514, state: 'closed', start: ago(now, 19 * DAY), end: ago(now, 9 * DAY) },
    size: Object.keys(SCOPE).length,
    tickets: { total: s.tickets.length, scope: n(s.tickets, ['actual', 'anterior', 'fix']), actual: n(s.tickets, ['actual']) },
    specs: { total: s.specs.length, scope: n(s.specs, ['actual', 'anterior', 'fix']), actual: n(s.specs, ['actual']) },
  };
  s.automation = {
    triage: Object.assign({}, automation.triage, {
      next: automation.triage.state === 'Disabled' ? null : iso(nextRun(now)), last: ago(now, 12), at: iso(new Date(now)),
      schedule: { intervalMin: 10, startAt: '08:00', startHour: 8, endHour: 18, days: 'L–V' },
    }),
    autoimpl: Object.assign({}, automation.autoimpl),
    dailyCap: 10, lastAction: null,
  };
  return s;
}
const STAGE: Record<string, string> = {
  TRIAGE_OK: 'triado', TRIAGE_FOLLOWUP: 'seguimiento', TRIAGE_SKIP: 'omitido', TRIAGE_FAIL: 'triage falló',
  auth_error: 'triage falló', timeout: 'triage falló', error: 'triage falló',
  ok: 'implementado', 'ok-sin-push': 'implementado sin push', fallido: 'implementación falló',
};
function phaseOf(t: any, specKeys: Set<string>): string {
  const st = t.stage || '';
  if (/falló/.test(st)) return 'fallido';
  if (/^implementado/.test(st)) return t.branch && !/sin push/.test(st) ? 'pr' : 'implementado';
  if (specKeys.has(t.key)) return 'spec';
  if (st === 'dudas resueltas' || (t.labels || []).includes('ia-dudas-resueltas')) return 'resuelto';
  if (st === 'nuevo') return 'nuevo';
  return 'triado';
}
// Mock of POST /api/automation: toggles the in-memory state.
export function setAutomation(target: string, action: string): void {
  const ts = iso(new Date());
  if (target === 'triage') automation.triage.state = action === 'pause' ? 'Disabled' : 'Ready';
  else { automation.autoimpl.enabled = action !== 'pause'; automation.autoimpl.paused = action === 'pause'; }
  automation[target].lastAction = { ts, target, action, result: 'ok' };
}
export function prText(key: string): { key: string; branch: null; title: string; description: string } {
  return { key, branch: null, title: `[${key}]: Example change generated by AutoImpl`,
    description: `## Summary\nExample PR text for ${key} (mock data).\n\n> Implemented automatically by \`/stratis-autoimpl\`; must be reviewed before merging.\n\n## Changes\n- \`src/app/components/footer/footer.jsx\`: dynamic year.\n\n## Tests\n- \`npm test\` ok · \`build:qa\` ok` };
}

// Simulator: cycles the characters through idle → working → success/failed and appends events.
type OnChange = (d: Summary, states: Record<string, any>) => void;
let current: { get: () => Summary; set: (d: Summary) => void; onChange: OnChange; states?: Record<string, any> } | null = null;
export function simulator(onChange: OnChange): void {
  let data: any = build(); current = { get: () => data, set: (d) => { data = d; }, onChange };
  const plan: [string, string, string, string | null][] = [
    ['triage', 'SED-1834', 'triando', 'TRIAGE_OK'],
    ['investigator', 'SED-1832', 'investigando', null],
    ['autoimpl', 'SED-1834', 'implementando', 'ok'],
    ['specwriter', 'SED-1834', 'escribiendo spec', null],
    ['triage', 'SED-1835', 'triando', 'TRIAGE_FAIL'],
    ['reviewer', 'SED-1832', 'revisando', null],
    ['autoimpl', 'SED-1836', 'implementando', 'fallido'],
    ['triage', 'SED-1822', 'seguimiento', 'TRIAGE_FOLLOWUP'],
  ];
  const states: Record<string, any> = {
    triage: { state: 'idle', text: 'SED-1831 · triado' }, autoimpl: { state: 'idle', text: 'SED-1831 · listo' },
    investigator: { state: 'idle', text: 'SED-1832 · en espera' }, reviewer: { state: 'idle', text: 'SED-1832 · en espera' },
    specwriter: { state: 'idle', text: 'SED-1832 · editado' },
    ceo: { inSession: true },
  };
  current.states = states;
  setInterval(() => { states.ceo = { inSession: !states.ceo.inSession }; onChange(data, states); }, 45000);
  let i = 0;
  function step() {
    const [who, key, verb, result] = plan[i % plan.length]; i++;
    states[who] = { state: 'working', text: `${key} · ${verb}` };
    if (who === 'investigator' || who === 'reviewer') {
      data.events.push(sesEv(iso(new Date()), `Subagente stratis-${who} trabajando`, 'sesión 7c1e2a90', 'info', who));
      data.live.activeAgents = [{ agent: 'stratis-' + who, session: '7c1e2a90', since: iso(new Date()) }];
      data = finalize(data, Date.now());
    }
    onChange(data, states);
    setTimeout(() => {
      const failed = result === 'TRIAGE_FAIL' || result === 'fallido';
      states[who] = { state: failed ? 'failed' : 'success', text: `${key} · ${failed ? 'falló' : 'listo'}` };
      const ts = iso(new Date());
      if (who === 'triage') data.events.push(triageRun(ts, key, result as string, result === 'TRIAGE_FOLLOWUP' ? 'followup' : 'new', { meta: { kind: 'new', durationSec: 110, numTurns: 28, cost: 1.02 } }));
      if (who === 'autoimpl') data.events.push(failed
        ? implRun(ts, key, 'fallido', { slug: 'customerview', kind: 'fix' }, 'el gate de seguridad rechazó el diff (archivo fuera del alcance)')
        : implRun(ts, key, 'ok', { slug: 'backoffice', kind: 'fix', branch: `fix/${key}-ejemplo`, files: 3, lines: 41, testsExit: 0, buildExit: 0, durationMin: 4.1, numTurns: 27, cost: 0.92, evidence: 'public: VERIFY_OK' }, 'Cambio de ejemplo generado por el simulador.'));
      if (who === 'specwriter') { data.specs[0].mtime = ts; }
      if (who === 'investigator' || who === 'reviewer') { data.events.push(sesEv(ts, `Subagente stratis-${who} terminó`, 'sesión 7c1e2a90', 'ok', who)); data.live.activeAgents = []; }
      data = finalize(data, Date.now());
      onChange(data, states);
      setTimeout(() => { states[who] = { state: 'idle', text: `${key} · ${failed ? 'pendiente' : 'listo'}` }; onChange(data, states); }, 5000);
    }, 6500);
  }
  onChange(data, states);
  setTimeout(step, 1200);
  setInterval(step, 7000);
}
// Re-run finalize after a mock automation toggle so the panel shows it at once.
export function refresh(): void { if (!current) return; const d = finalize(current.get(), Date.now()); current.set(d); current.onChange(d, current.states || {}); }
