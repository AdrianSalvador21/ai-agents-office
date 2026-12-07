// Mi día — HTTP routes for the dashboard (mounted by server.mjs under /api/myday). Reads are open to the page;
// every POST needs the console token (same X-Office-Token as the Consola). Slow work (Jira, Outlook, claude -p)
// runs in the background and the page polls GET /api/myday.
import fs from 'node:fs';
import { ymd, isYmd, at, isWeekday, dayLabel, run, logAction, DAY, MYDAY_DIR } from './lib.mjs';
import { getDaily, listDailies, saveDaily, generateDaily, readWorking } from './daily.mjs';
import { loadDay, propose, editBlock, unlock, register, setSkip, skipped, history } from './hours.mjs';
import { loadBriefing, buildBriefing } from './briefing.mjs';
import { listPreps, prepareMeeting, skipPrep, preparable } from './prep.mjs';
import { readAgenda } from './agenda.mjs';
import { PAUSED } from './cli.mjs';

const busy = new Map(); // job name -> started ms
function background(name, fn) {
  if (busy.has(name)) return false;
  busy.set(name, Date.now());
  Promise.resolve().then(fn).catch((e) => logAction({ what: 'api-error', job: name, error: String(e && e.message).slice(0, 200) }))
    .finally(() => busy.delete(name));
  return true;
}
const task = { state: 'desconocido', next: null, at: 0 };
async function taskState() {
  if (Date.now() - task.at < 60000 || process.platform !== 'win32') return task;
  task.at = Date.now();
  const r = await run('powershell.exe', ['-NoProfile', '-NonInteractive', '-Command',
    "$t = Get-ScheduledTask -TaskPath '\\Stratis\\' -TaskName 'Mi dia' -ErrorAction SilentlyContinue; if (-not $t) { 'sin registrar' } else { $i = $t | Get-ScheduledTaskInfo; '{0}|{1}' -f $t.State, $(if ($i.NextRunTime) { $i.NextRunTime.ToString('s') } else { '' }) }"]);
  const [state, next] = r.out.trim().split('|');
  task.state = state || 'desconocido'; task.next = next || null;
  return task;
}

export function createMyDay({ authorized, readBody }) {
  // When the panel opens after 08:00 on a weekday and the morning work is missing, do it now.
  function ensureMorning(date) {
    const now = new Date();
    if (date !== ymd(now) || !isWeekday(date) || now < at(date, '08:00') || fs.existsSync(PAUSED)) return;
    if (!loadBriefing(date)) background('briefing', () => buildBriefing(date));
    if (!getDaily(date)) background(`daily:${date}`, () => generateDaily(date));
  }
  function ensureHours(date) {
    if (!isWeekday(date)) return;
    const d = loadDay(date);
    const stale = !d || (!d.written && !d.locked && Date.now() - Date.parse(d.proposedAt) > 15 * 60000);
    if (stale) background(`hours:${date}`, () => propose(date, { force: true }));
  }

  async function state(date) {
    ensureMorning(date); ensureHours(date);
    const agenda = await readAgenda(date);
    const preps = listPreps(date);
    return {
      date, label: dayLabel(date), today: ymd(new Date()), paused: fs.existsSync(PAUSED), task: await taskState(),
      busy: [...busy.keys()], working: readWorking(),
      daily: getDaily(date),
      hours: loadDay(date), skipped: skipped().includes(date), skippedDays: skipped().filter((d) => d >= ymd(new Date())),
      hoursHistory: history(8), rules: { dailyKey: DAY.dailyKey, end: DAY.workEnd },
      briefing: loadBriefing(date),
      meetings: (agenda.items || []).filter((m) => !m.allDay).map((m) => {
        const p = preps.find((x) => x.index === m.index && x.subject === m.subject && x.start === m.start) || null;
        return { index: m.index, subject: m.subject, start: m.start, end: m.end, preparable: preparable(m),
          prep: p ? { status: p.status, text: p.text || null, error: p.error || null, auto: !!p.auto, cost: p.cost || null, createdAt: p.createdAt || null } : null };
      }),
      agendaState: agenda.state,
    };
  }

  const json = (res, code, obj) => { res.writeHead(code, { 'Content-Type': 'application/json; charset=utf-8', 'Cache-Control': 'no-store' }); res.end(JSON.stringify(obj)); };

  async function handle(req, res, url) {
    const route = url.pathname.replace(/^\/api\/myday\/?/, '');
    try {
      if (req.method === 'GET') {
        const date = isYmd(url.searchParams.get('date')) ? url.searchParams.get('date') : ymd(new Date());
        if (route === '') return json(res, 200, await state(date));
        if (route === 'dailies') return json(res, 200, { dailies: listDailies(80) });
        return json(res, 404, { error: 'Ruta desconocida.' });
      }
      if (req.method !== 'POST') return json(res, 405, { error: 'Método no permitido.' });
      if (!authorized(req)) return json(res, 403, { error: 'Falta el token de la consola. Abre la URL que imprimió el servidor.' });
      const b = await readBody(req);
      const date = isYmd(b.date) ? b.date : ymd(new Date());
      switch (route) {
        case 'daily/save': return json(res, 200, { daily: saveDaily(date, b.text) });
        case 'daily/regenerate':
          background(`daily:${date}`, () => generateDaily(date, { force: true }));
          return json(res, 202, { ok: true });
        case 'hours/refresh':
          if (loadDay(date) && loadDay(date).written) return json(res, 409, { error: 'Ese día ya se registró.' });
          unlock(date); background(`hours:${date}`, () => propose(date, { force: true }));
          return json(res, 202, { ok: true });
        case 'hours/edit': return json(res, 200, { hours: editBlock(date, String(b.id || ''), { key: b.key, activity: b.activity, minutes: b.minutes }) });
        case 'hours/register':
          if (skipped().includes(date)) return json(res, 409, { error: 'Ese día está marcado como no registrar.' });
          background(`register:${date}`, () => register(date, { trigger: 'manual' }));
          return json(res, 202, { ok: true });
        case 'hours/skip': return json(res, 200, { skipped: setSkip(date, !!b.on) });
        case 'prep': {
          const index = Number(b.index);
          if (!Number.isInteger(index) || index < 0 || index > 39) return json(res, 400, { error: 'Reunión inválida.' });
          background(`prep:${date}:${index}`, () => prepareMeeting(date, index));
          return json(res, 202, { ok: true });
        }
        case 'prep/skip': return json(res, 200, { prep: skipPrep(date, Number(b.index), b.on !== false) });
        case 'pause':
          if (b.on) { fs.mkdirSync(MYDAY_DIR, { recursive: true }); fs.writeFileSync(PAUSED, ''); } else fs.rmSync(PAUSED, { force: true });
          logAction({ what: 'pause', on: !!b.on });
          return json(res, 200, { paused: fs.existsSync(PAUSED) });
        default: return json(res, 404, { error: 'Ruta desconocida.' });
      }
    } catch (e) {
      return json(res, 400, { error: String(e && e.message || 'Solicitud inválida.').slice(0, 200) });
    }
  }
  return { handle };
}
