// Mi día — the user's Outlook (classic) agenda for one day, through agenda.ps1. Never throws: on any failure the
// agenda is empty with a state that says why, and the rest of Mi día works without it.
import path from 'node:path';
import { HERE, run, isYmd, sanitize } from './lib.ts';

export interface AgendaItem { index: number; subject: string; start: string; end: string; allDay: boolean; body?: string }
export interface Agenda { state: string; items: AgendaItem[] }

const cache = new Map<string, { at: number; value: Agenda }>();
const TTL_MS = 10 * 60000;

export async function readAgenda(date: string, { bodyOf = -1, fresh = false }: { bodyOf?: number; fresh?: boolean } = {}): Promise<Agenda> {
  if (!isYmd(date)) return { state: 'error', items: [] };
  const useCache = bodyOf < 0 && !fresh;
  const hit = cache.get(date);
  if (useCache && hit && Date.now() - hit.at < TTL_MS) return hit.value;
  if (process.platform !== 'win32') return { state: 'no-disponible', items: [] };
  const args = ['-NoProfile', '-NonInteractive', '-ExecutionPolicy', 'Bypass', '-File', path.join(HERE, 'agenda.ps1'), '-Date', date];
  if (Number.isInteger(bodyOf) && bodyOf >= 0 && bodyOf < 40) args.push('-BodyOf', String(bodyOf));
  const r = await run('powershell.exe', args, { timeout: 45000 });
  let value: Agenda;
  try {
    const o = JSON.parse(r.out.trim());
    value = {
      state: o.state, items: (o.items || []).map((it: any, i: number): AgendaItem => ({
        index: i, subject: sanitize(String(it.subject || '').trim()).slice(0, 160), start: it.start, end: it.end, allDay: !!it.allDay,
        ...(it.body != null ? { body: String(it.body) } : {}),
      })),
    };
  } catch { value = { state: r.ok ? 'error' : 'sin-outlook', items: [] }; }
  if (useCache && value.state === 'ok') cache.set(date, { at: Date.now(), value });
  return value;
}

export const isDailyMeeting = (it: { subject: string }): boolean => /^\s*daily\b/i.test(it.subject);
// Routine blocks that are not real meetings: never mentioned in the daily, never prepared, never logged as a meeting.
// Parking Lot is optional (only used when someone brings a topic), so it is treated as routine too.
export const isRoutine = (it: { subject: string }): boolean => isDailyMeeting(it) || /registro de horas|parking lot/i.test(it.subject);
