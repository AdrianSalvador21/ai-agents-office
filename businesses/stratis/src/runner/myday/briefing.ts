// Mi día — morning briefing (no AI): what happened since the previous workday at 17:00 (triage / AutoImpl runs,
// your sprint tickets that changed status) and today's agenda. Saved in myday\briefing\<date>.json.
import path from 'node:path';
import type { Briefing } from '@office/core';
import { BRIEF_DIR, MYDAY_DIR, TRIAGE_DIR, readText, readJson, writeJson, at, prevWorkday, search, dayLabel, logAction } from './lib.ts';
import { readAgenda, isRoutine } from './agenda.ts';

type News = Briefing['since'][number];
const SNAPSHOT = path.join(MYDAY_DIR, 'sprint-snapshot.json');
export const loadBriefing = (date: string): Briefing | null => readJson(path.join(BRIEF_DIR, `${date}.json`));

function pipelineSince(fromMs: number): News[] {
  const out: News[] = [];
  const months = new Set([new Date(fromMs), new Date()].map((d) => `${d.getFullYear()}-${String(d.getMonth() + 1).padStart(2, '0')}`));
  for (const mon of months) {
    for (const raw of (readText(path.join(TRIAGE_DIR, `triage-${mon}.log`)) || '').split(/\r?\n/)) {
      let o: any; try { o = JSON.parse(raw); } catch { continue; }
      if (!o || !o.key || Date.parse(o.ts) < fromMs) continue;
      if (o.event === 'autoimpl' && !o.republished) out.push({ key: o.key, kind: o.result === 'ok' ? 'ok' : o.result === 'fallido' ? 'fail' : 'info', text: o.result === 'ok' ? 'se implementó solo; la rama está lista para revisar.' : o.result === 'fallido' ? 'la implementación automática falló.' : `implementación: ${o.result}.` });
      else if (!o.event && o.result === 'TRIAGE_OK') out.push({ key: o.key, kind: 'info', text: o.kind === 'followup' ? 'recibió seguimiento del triage.' : 'llegó nuevo y ya tiene triage.' });
      else if (!o.event && /FAIL|error|timeout/.test(o.result || '')) out.push({ key: o.key, kind: 'fail', text: 'el triage falló.' });
    }
  }
  // Last entry per key and kind of news.
  const seen = new Map<string, News>(); for (const e of out) seen.set(`${e.key}:${e.text}`, e);
  return [...seen.values()];
}

interface Change { key: string; from: string; to: string | null; summary: string }
async function sprintChanges(date: string): Promise<{ changes: Change[]; open: number | null; error?: boolean }> {
  try {
    const mine = await search('assignee = currentUser() AND sprint in openSprints() ORDER BY updated DESC', 'summary,status', 60);
    const prev = readJson(SNAPSHOT);
    const now = Object.fromEntries(mine.map((i) => [i.key, i.status]));
    const open = mine.filter((i) => i.category !== 'done').length;
    // One snapshot per day: a rebuilt briefing of the same day reuses that day's changes.
    if (prev && prev.date === date) return { changes: prev.changes || [], open };
    const changes: Change[] = prev ? mine.filter((i) => prev.statuses[i.key] && prev.statuses[i.key] !== i.status)
      .map((i) => ({ key: i.key, from: prev.statuses[i.key], to: i.status, summary: i.summary })) : [];
    writeJson(SNAPSHOT, { date, statuses: now, changes });
    return { changes, open };
  } catch { return { changes: [], open: null, error: true }; }
}

export async function buildBriefing(date: string, { force = false }: { force?: boolean } = {}): Promise<Briefing> {
  const saved = loadBriefing(date);
  if (saved && !force) return saved;
  const from = at(prevWorkday(date), '17:00').getTime();
  const [sprint, agenda] = await Promise.all([sprintChanges(date), readAgenda(date)]);
  const since: News[] = [
    ...pipelineSince(from),
    ...sprint.changes.map((c) => ({ key: c.key, kind: 'info', text: `pasó de ${c.from} a ${c.to}.` })),
  ];
  const b: Briefing = {
    date, label: dayLabel(date), createdAt: new Date().toISOString(), since,
    agenda: { state: agenda.state, items: (agenda.items || []).filter((m) => !m.allDay).map((m) => ({ index: m.index, subject: m.subject, start: m.start, end: m.end, routine: isRoutine(m) })) },
    sprintOpen: sprint.open,
  };
  writeJson(path.join(BRIEF_DIR, `${date}.json`), b);
  logAction({ what: 'briefing', date, items: since.length });
  return b;
}
