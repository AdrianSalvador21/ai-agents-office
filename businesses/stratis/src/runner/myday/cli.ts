// Mi día — command line. The scheduled task "\Stratis\Mi dia" runs `cli.ts tick` (through tsx) every 15 minutes on
// weekdays; each tick decides what is due:
//   from 08:00  briefing + Karen's daily draft (once a day), and missed hours of the previous days
//   all day     Karen prepares each real meeting starting within the next hour
//   from 17:00  Tempo hours of today
// Paused while %LOCALAPPDATA%\stratis-office\myday\paused exists (toggle from the panel).
//
//   npm run myday -- tick                          (from the repo root)
//   npm run myday -- morning [YYYY-MM-DD]          briefing + daily (regenerates the daily)
//   npm run myday -- propose [YYYY-MM-DD]          prints the hours proposal, writes nothing to Jira
//   npm run myday -- register YYYY-MM-DD           writes that day's hours to Jira now
//   npm run myday -- prep YYYY-MM-DD <index>       prepares one meeting
import fs from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import { MYDAY_DIR, PAUSED, readJson, writeJson, ymd, at, isWeekday, isYmd, logAction, fmtMin } from './lib.ts';
import { buildBriefing } from './briefing.ts';
import { generateDaily, getDaily } from './daily.ts';
import { propose, register, catchUp } from './hours.ts';
import { tickPreps, prepareMeeting } from './prep.ts';

export { PAUSED };
const LOCK = path.join(MYDAY_DIR, 'tick.lock');
const STATE = path.join(MYDAY_DIR, 'tick-state.json');

function takeLock(): boolean {
  try {
    const st = fs.statSync(LOCK);
    if (Date.now() - st.mtimeMs < 30 * 60000) return false; // a tick still running (or died < 30 min ago)
  } catch { /* no lock */ }
  fs.mkdirSync(MYDAY_DIR, { recursive: true });
  fs.writeFileSync(LOCK, String(process.pid));
  return true;
}
const step = async <T>(name: string, fn: () => Promise<T>): Promise<T | null> => {
  try { const r = await fn(); return r; } catch (e) { const err = e as Error | undefined; logAction({ what: 'tick-error', step: name, error: String(err && err.message).slice(0, 200) }); console.error(`${name}: ${err && err.message}`); return null; }
};

export async function tick(now = new Date()): Promise<{ skipped: string } | { did: string[] }> {
  const today = ymd(now);
  if (!isWeekday(today)) return { skipped: 'fin de semana' };
  if (fs.existsSync(PAUSED)) return { skipped: 'pausado' };
  if (!takeLock()) return { skipped: 'otro pulso en curso' };
  const state = readJson(STATE) || {};
  const did: string[] = [];
  try {
    if (now >= at(today, '08:00') && state.morning !== today) {
      await step('briefing', () => buildBriefing(today));
      if (!getDaily(today)) await step('daily', () => generateDaily(today));
      await step('hours-catchup', () => catchUp(now, { includeToday: false }));
      state.morning = today; writeJson(STATE, state); did.push('mañana');
    }
    const preps = await step('preps', () => tickPreps(now));
    if (preps && preps.length) did.push(`${preps.length} reunión(es) preparada(s)`);
    if (now >= at(today, '17:00') && state.evening !== today) {
      const r = await step('hours', () => catchUp(now));
      // Retried on the next tick (until 17:45) when Jira failed; a skipped day counts as done.
      if (r && r.every((x) => x.ok || x.reason)) { state.evening = today; writeJson(STATE, state); }
      if (r && r.length) did.push(`horas: ${r.map((x) => `${x.date} ${x.ok ? 'ok' : x.reason || 'error'}`).join(', ')}`);
    }
  } finally { try { fs.unlinkSync(LOCK); } catch { /* gone */ } }
  return { did };
}

async function main() {
  const [cmd = 'tick', a, b] = process.argv.slice(2);
  const date = isYmd(a) ? a : ymd(new Date());
  if (cmd === 'tick') { const r = await tick(); console.log(JSON.stringify(r)); return; }
  if (cmd === 'morning') { await buildBriefing(date, { force: true }); const d = await generateDaily(date, { force: true }); console.log(d!.text); return; }
  if (cmd === 'propose') {
    const d = await propose(date, { force: true });
    for (const x of d.existing) console.log(`  ya registrado  ${x.start}  ${x.key}  ${fmtMin(x.minutes)}`);
    for (const x of d.blocks) console.log(`  ${x.start.padStart(5)}  ${x.key.padEnd(9)} [${x.activity}] ${fmtMin(x.minutes)}  · ${x.why}`);
    console.log(`  total ${fmtMin(d.totalMinutes)}${d.notes.length ? '\n  ' + d.notes.join('\n  ') : ''}`);
    return;
  }
  if (cmd === 'register' && isYmd(a)) { const r = await register(a); console.log(JSON.stringify({ ok: r.ok, errors: r.errors, reason: r.reason })); return; }
  if (cmd === 'prep' && isYmd(a) && /^\d+$/.test(b || '')) {
    const p = await prepareMeeting(a, Number(b)); console.log(p.status === 'ok' ? p.text : `${p.status}: ${p.error || ''}`); return;
  }
  console.log('Uso: tick | morning [fecha] | propose [fecha] | register <fecha> | prep <fecha> <índice>');
  process.exitCode = 2;
}

if (process.argv[1] && path.resolve(process.argv[1]) === fileURLToPath(import.meta.url)) {
  main().catch((e) => { console.error(e && e.message); process.exitCode = 1; });
}
