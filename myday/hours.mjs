// Mi día — automatic Tempo hours. Personal, explicit exception to SED-1583 / /stratis-log-hours (which always
// preview and never estimate): the user asked for 8 h logged every weekday at 17:00 without intervention.
//
// Fixed rules (no AI):
//   9:30–9:45   SSM-146 [Daily]
//   meetings    Outlook meetings between 9:45 and 17:30 -> SSM-146 [Reunión]
//   the rest    up to 17:30, split across the day's tickets by activity points (activity.mjs), in 15-min slots,
//               at most 4 tickets, blocks of at least 30 min, in the order the work happened.
//   no signal   tickets worked the previous workday that are still open, then the user's sprint tickets in progress,
//               then the ones to do.
// Never duplicates: worklogs the user already has that day keep their slots and count toward the 8 h; a day that
// already has an [auto] worklog is never written again. Days marked "no registrar" are skipped.
import path from 'node:path';
import {
  DAY, HOURS_DIR, MYDAY_DIR, readJson, writeJson, at, addDays, prevWorkday, isWeekday, isYmd, ymd, hhmm, fmtMin,
  jira, myself, search, adf, jiraStarted, logAction, parseYmd,
} from './lib.mjs';
import { collectActivity, describe, why } from './activity.mjs';
import { readAgenda, isRoutine } from './agenda.mjs';

const SLOT = DAY.slotMin * 60000;
const SKIP_FILE = path.join(MYDAY_DIR, 'skip.json');
const CONFIG_FILE = path.join(MYDAY_DIR, 'config.json');
const fileOf = (date) => path.join(HOURS_DIR, `${date}.json`);
export const loadDay = (date) => readJson(fileOf(date));
const saveDay = (date, d) => writeJson(fileOf(date), d);

// ---------------------------------------------------------------- skip days ("Hoy no registrar")
export const skipped = () => (readJson(SKIP_FILE) || { dates: [] }).dates;
export function setSkip(date, on) {
  const set = new Set(skipped());
  if (on) set.add(date); else set.delete(date);
  writeJson(SKIP_FILE, { dates: [...set].sort() });
  logAction({ what: 'hours-skip', date, on });
  return [...set].sort();
}
// Days before Mi día was installed are never backfilled.
export function since() {
  const c = readJson(CONFIG_FILE);
  if (c && isYmd(c.since)) return c.since;
  const today = ymd(new Date()); writeJson(CONFIG_FILE, { ...(c || {}), since: today }); return today;
}

// ---------------------------------------------------------------- existing worklogs of the user that day
async function existingWorklogs(date) {
  const me = await myself();
  const issues = await search(`worklogAuthor = currentUser() AND worklogDate = "${date}"`, 'summary', 50);
  const from = at(date, '00:00').getTime(); const to = at(addDays(date, 1), '00:00').getTime();
  const out = [];
  for (const it of issues) {
    const j = await jira(`/rest/api/3/issue/${it.key}/worklog?startedAfter=${from - 1}&startedBefore=${to}&maxResults=100`);
    for (const w of j.worklogs || []) {
      if (!w.author || w.author.accountId !== me.accountId) continue;
      const start = Date.parse(w.started); if (start < from || start >= to) continue;
      const text = JSON.stringify(w.comment || '');
      out.push({ id: w.id, key: it.key, start, end: start + w.timeSpentSeconds * 1000, minutes: Math.round(w.timeSpentSeconds / 60), auto: text.includes('[auto]') });
    }
  }
  return out;
}

// ---------------------------------------------------------------- ticket choice
const ACTIVITY = (a) => (a.commits.length ? 'Implementación' : a.specs.length ? 'Documentación' : 'Análisis');
async function sprintFallback(exclude) {
  try {
    const list = await search('assignee = currentUser() AND sprint in openSprints() AND statusCategory != Done ORDER BY statusCategory DESC, rank ASC', 'summary,status,issuetype,parent', 30);
    return list.filter((i) => !exclude.has(i.key) && !/sub/i.test(i.type || ''))
      .map((i) => ({ key: i.key, score: i.category === 'indeterminate' ? 20 : 10, activity: i.category === 'indeterminate' ? 'Implementación' : 'Análisis', why: `sprint · ${i.status}`, source: 'sprint' }));
  } catch { return []; }
}
async function chooseTickets(date, act) {
  const today = Object.values(act.byKey).filter((a) => a.score > 0 && a.key !== DAY.dailyKey)
    .map((a) => ({ key: a.key, score: a.score, activity: ACTIVITY(a), why: why(a), firstAt: a.firstAt, source: 'hoy' }));
  let list = today.sort((a, b) => b.score - a.score);
  const total = list.reduce((s, t) => s + t.score, 0);
  if (total < 60) {
    // Little or no signal today: continue yesterday's tickets that are still open, then the sprint.
    const prev = prevWorkday(date);
    // Yesterday = what was logged (auto blocks and manual worklogs, by minutes) plus its activity.
    const prevDay = loadDay(prev) || {};
    const weight = {}; const actOf = {};
    for (const b of [...(prevDay.blocks || []), ...(prevDay.existing || [])]) {
      if (b.key === DAY.dailyKey || b.key === DAY.meetingKey) continue;
      weight[b.key] = (weight[b.key] || 0) + b.minutes; if (b.activity) actOf[b.key] = b.activity;
    }
    const prevAct = await collectActivity(prev, { withJira: false }).catch(() => ({ byKey: {} }));
    for (const a of Object.values(prevAct.byKey)) { weight[a.key] = (weight[a.key] || 0) + a.score; actOf[a.key] = actOf[a.key] || ACTIVITY(a); }
    const prevKeys = Object.keys(weight).sort((a, b) => weight[b] - weight[a]).slice(0, 6);
    const info = await describe(prevKeys).catch(() => ({}));
    for (const k of prevKeys) {
      if (list.some((t) => t.key === k) || (info[k] && info[k].category === 'done')) continue;
      list.push({ key: k, score: Math.max(10, Math.round(weight[k] / 4)), activity: actOf[k] || 'Implementación', why: 'continuación del día anterior', source: 'ayer' });
    }
    if (list.reduce((s, t) => s + t.score, 0) < 60) list.push(...(await sprintFallback(new Set(list.map((t) => t.key)))).slice(0, 2));
  }
  return list.slice(0, DAY.maxTickets);
}

// Minutes per ticket: proportional to score, in whole slots, blocks of at least minBlockMin (largest remainder).
function split(tickets, slots) {
  let list = [...tickets];
  for (;;) {
    const total = list.reduce((s, t) => s + t.score, 0) || 1;
    const raw = list.map((t) => (t.score / total) * slots);
    const n = raw.map(Math.floor);
    let left = slots - n.reduce((a, b) => a + b, 0);
    raw.map((r, i) => [r - n[i], i]).sort((a, b) => b[0] - a[0]).forEach(([, i]) => { if (left > 0) { n[i]++; left--; } });
    const minSlots = DAY.minBlockMin / DAY.slotMin;
    const tooSmall = n.findIndex((x) => x < minSlots);
    if (tooSmall < 0 || list.length === 1) return list.map((t, i) => ({ ...t, slots: n[i] }));
    list = list.filter((_, i) => i !== list.indexOf(list.reduce((m, t) => (t.score < m.score ? t : m))));
  }
}

// ---------------------------------------------------------------- proposal
export async function propose(date, { force = false } = {}) {
  const saved = loadDay(date);
  if (saved && !force && (saved.locked || saved.written)) return saved;
  const dayStart = at(date, DAY.dailyStart).getTime(); const dayEnd = at(date, DAY.workEnd).getTime();
  const nSlots = (dayEnd - dayStart) / SLOT;
  const owner = new Array(nSlots).fill(null); // slot -> 'existing' | block seed
  const notes = [];

  let existing = [];
  try { existing = await existingWorklogs(date); } catch (e) { notes.push(`No se pudieron leer tus registros de Jira (${e.message}).`); }
  const existingMin = existing.reduce((s, w) => s + w.minutes, 0);
  for (const w of existing) for (let i = 0; i < nSlots; i++) { const s = dayStart + i * SLOT; if (s < w.end && s + SLOT > w.start) owner[i] = 'existing'; }

  const blocks = [];
  const put = (i, seed) => { if (owner[i] == null) { owner[i] = seed; return true; } return false; };
  // Daily
  const dailySeed = { key: DAY.dailyKey, activity: 'Daily', why: 'fijo · daily del equipo', fixed: true };
  put(0, dailySeed);
  // Meetings
  const agenda = await readAgenda(date);
  if (agenda.state === 'sin-cuenta') notes.push('Outlook clásico sin cuenta: no se consideraron reuniones.');
  else if (agenda.state !== 'ok') notes.push('No se pudo leer Outlook: no se consideraron reuniones.');
  for (const m of agenda.items || []) {
    if (m.allDay || isRoutine(m)) continue;
    const s = Date.parse(m.start); const e = Date.parse(m.end);
    const seed = { key: DAY.meetingKey, activity: 'Reunión', why: `${m.subject} (Outlook)`, fixed: true };
    for (let i = 1; i < nSlots; i++) { const t = dayStart + i * SLOT; if (t < e && t + SLOT > s) put(i, seed); }
  }
  // Tickets
  const free = owner.map((o, i) => (o == null ? i : -1)).filter((i) => i >= 0);
  const budget = Math.max(0, Math.floor((DAY.totalMin - existingMin - owner.filter((o) => o && o !== 'existing').length * DAY.slotMin) / DAY.slotMin));
  const fillSlots = free.slice(0, budget);
  const act = await collectActivity(date);
  const tickets = await chooseTickets(date, act);
  if (fillSlots.length && !tickets.length) notes.push('Sin actividad ni tickets del sprint: quedan horas sin asignar.');
  if (fillSlots.length && tickets.length) {
    const parts = split(tickets, fillSlots.length).sort((a, b) => (a.firstAt || Infinity) - (b.firstAt || Infinity));
    let k = 0;
    for (const p of parts) {
      const seed = { key: p.key, activity: p.activity, why: p.why, source: p.source };
      for (let n = 0; n < p.slots; n++) owner[fillSlots[k++]] = seed;
    }
  }
  // Slots -> blocks (contiguous slots of the same seed)
  for (let i = 0; i < nSlots; i++) {
    const o = owner[i]; if (!o || o === 'existing') continue;
    const last = blocks[blocks.length - 1];
    if (last && last.seed === o && last.endSlot === i) { last.endSlot = i + 1; continue; }
    blocks.push({ seed: o, startSlot: i, endSlot: i + 1 });
  }
  const info = await describe([...new Set(blocks.map((b) => b.seed.key))]).catch(() => ({}));
  const day = {
    date, version: 1, proposedAt: new Date().toISOString(), locked: false, written: false,
    existing: existing.map((w) => ({ key: w.key, start: hhmm(new Date(w.start)), minutes: w.minutes, auto: w.auto })),
    existingMinutes: existingMin, notes,
    signals: { sessions: act.sessions, commits: act.commits, specFiles: act.specFiles, jira: act.jira.ok, agenda: agenda.state, meetings: (agenda.items || []).length },
    blocks: blocks.map((b, i) => {
      const s = new Date(dayStart + b.startSlot * SLOT); const minutes = (b.endSlot - b.startSlot) * DAY.slotMin;
      return {
        id: `b${i + 1}`, key: b.seed.key, activity: b.seed.activity, start: hhmm(s), minutes, why: b.seed.why, source: b.seed.source || 'fijo',
        summary: info[b.seed.key] ? info[b.seed.key].summary : null, worklogId: null,
      };
    }),
  };
  day.totalMinutes = day.blocks.reduce((s, b) => s + b.minutes, 0) + existingMin;
  if (saved && saved.skippedNote) day.skippedNote = saved.skippedNote;
  saveDay(date, day);
  return day;
}

// The user edits one block (ticket, activity, minutes); the day is then locked so 17:00 uses it as is.
export function editBlock(date, id, { key, activity, minutes }) {
  const d = loadDay(date); if (!d) throw new Error('No hay propuesta para ese día.');
  if (d.written) throw new Error('Ese día ya se registró en Tempo.');
  const b = d.blocks.find((x) => x.id === id); if (!b) throw new Error('Bloque no encontrado.');
  if (key != null) { if (!/^(SED|SSM|SSU)-\d{1,6}$/.test(key)) throw new Error('Ticket inválido.'); b.key = key; }
  if (activity != null) { if (!['Daily', 'Reunión', 'Análisis', 'Implementación', 'QA', 'Documentación', 'Otro'].includes(activity)) throw new Error('Actividad inválida.'); b.activity = activity; }
  if (minutes != null) { const m = Number(minutes); if (!(m >= 0 && m <= 480 && m % DAY.slotMin === 0)) throw new Error('Minutos en múltiplos de 15.'); b.minutes = m; }
  b.edited = true;
  // Re-flow start times after the daily, keeping order.
  let t = at(date, DAY.dailyStart).getTime();
  for (const x of d.blocks) { if (x.minutes === 0) continue; x.start = hhmm(new Date(t)); t += x.minutes * 60000; }
  d.blocks = d.blocks.filter((x) => x.minutes > 0);
  d.locked = true; d.totalMinutes = d.blocks.reduce((s, x) => s + x.minutes, 0) + (d.existingMinutes || 0);
  saveDay(date, d); logAction({ what: 'hours-edit', date, id });
  return d;
}
export function unlock(date) { const d = loadDay(date); if (d && !d.written) { d.locked = false; saveDay(date, d); } return d; }

// ---------------------------------------------------------------- write to Jira (Tempo reads native worklogs)
export async function register(date, { trigger = 'manual' } = {}) {
  if (skipped().includes(date)) return { ok: false, reason: 'día marcado como no registrar' };
  let d = await propose(date);
  if (d.written) return { ok: true, already: true, day: d };
  const existing = await existingWorklogs(date);
  if (existing.some((w) => w.auto)) { d.written = true; d.writtenAt = new Date().toISOString(); d.notes = [...(d.notes || []), 'Ya había registros [auto] en Jira; no se escribió de nuevo.']; saveDay(date, d); return { ok: true, already: true, day: d }; }
  const errors = [];
  for (const b of d.blocks) {
    if (b.worklogId || !b.minutes) continue;
    const [h, m] = b.start.split(':').map(Number); const s = parseYmd(date); s.setHours(h, m, 0, 0);
    const what = b.activity === 'Daily' ? 'Daily del equipo' : b.activity === 'Reunión' ? b.why.replace(/ \(Outlook\)$/, '') : (b.summary || b.why || '').slice(0, 120);
    try {
      const w = await jira(`/rest/api/3/issue/${b.key}/worklog?notifyUsers=false`, {
        method: 'POST', body: { started: jiraStarted(s), timeSpentSeconds: b.minutes * 60, comment: adf(`[auto] [${b.activity}] ${what}`) },
      });
      b.worklogId = w && w.id ? String(w.id) : 'ok';
      saveDay(date, d);
    } catch (e) { errors.push(`${b.key}: ${e.message}`); }
  }
  d.written = errors.length === 0; d.writtenAt = new Date().toISOString(); d.trigger = trigger; d.errors = errors;
  saveDay(date, d);
  logAction({ what: 'hours-register', date, trigger, blocks: d.blocks.length, errors: errors.length });
  return { ok: errors.length === 0, day: d, errors };
}

// Today after 17:30 (or when the 17:00 task runs) plus up to 3 previous weekdays that were missed (PC off at
// 17:00) — those only if the machine shows activity that day, so a vacation is never filled in.
export async function catchUp(now = new Date(), { includeToday = true } = {}) {
  const first = since(); const results = [];
  const today = ymd(now);
  const days = [];
  for (let d = prevWorkday(today), n = 0; n < 3; d = prevWorkday(d), n++) if (d >= first) days.push(d);
  days.reverse();
  if (includeToday && isWeekday(today) && now >= at(today, '17:00')) days.push(today);
  for (const d of days) {
    if (skipped().includes(d)) continue;
    const saved = loadDay(d); if (saved && saved.written) continue;
    if (d !== today) {
      const act = await collectActivity(d, { withJira: false });
      if (!act.sessions && !act.commits && !act.specFiles) continue;
    }
    try { results.push({ date: d, ...(await register(d, { trigger: d === today ? 'auto-17' : 'auto-pendiente' })) }); }
    catch (e) { results.push({ date: d, ok: false, reason: e.message }); }
  }
  return results;
}

export function history(n = 10) {
  const out = []; let d = ymd(new Date()); const first = since();
  for (let i = 0; out.length < n && i < 30; i++, d = addDays(d, -1)) {
    if (!isWeekday(d)) continue;
    const x = loadDay(d);
    out.push({
      date: d, before: d < first, skipped: skipped().includes(d), written: !!(x && x.written), trigger: x ? x.trigger || null : null,
      totalMinutes: x ? x.totalMinutes : 0, errors: x && x.errors ? x.errors.length : 0,
      manualMinutes: x ? x.existingMinutes || 0 : 0,
      summary: x ? [...(x.existing || []), ...x.blocks].filter((b) => b.activity !== 'Daily').reduce((acc, b) => { acc[b.key] = (acc[b.key] || 0) + b.minutes; return acc; }, {}) : {},
    });
  }
  return out.map((h) => ({ ...h, summaryText: Object.entries(h.summary).map(([k, m]) => `${k} ${fmtMin(m)}`).join(' · ') }));
}
