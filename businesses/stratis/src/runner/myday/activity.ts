// Mi día — what the user worked on during one day, per ticket, from four local/Jira signals:
//   sessions  Claude Code hook events (hooks/office-event.ts): active minutes, attributed to the last
//             ticket key the session mentioned (prompt, skill argument or checked-out branch).
//   commits   own commits of the day in the workspace and every repo under repositories/.
//   specs     files under features/**/<KEY>-*/ modified that day.
//   jira      tickets the user updated that day (updatedBy). Too noisy on its own (bulk edits, test tickets, the
//             triage posting with the user's token), so it only reinforces a ticket that has another signal.
// Pipeline sessions (stratis-triage / stratis-autoimpl) and AutoImpl commits are not the user's work and are skipped.
import fs from 'node:fs';
import path from 'node:path';
import { ROOT, OFFICE_DIR, readText, listDir, at, addDays, keysIn, run, search, myself, sanitize, type SearchIssue } from './lib.ts';

export const WEIGHTS = { minute: 1, commit: 20, jira: 15, spec: 10 };
const GAP_MIN = 15;          // a pause longer than this ends an active stretch
const PROMPT_MIN = 2;        // every prompt counts at least this much
const PIPELINE = /^(stratis-triage|stratis-autoimpl)$/;
const AUTO_COMMIT = /\(auto\)\s*$|light spec for the automatic implementation/i;
const AUTHOR = 'Adrian Salvador';

interface HookEvent { t: number; ts: string; event: string; session?: string; command?: string; skill?: string; dir?: string; auto?: string; keys?: string[]; branchKeys?: string[] }
export interface Commit { key: string | null; repo: string; when: string; subject: string }
export interface KeyActivity { key: string; minutes: number; commits: Commit[]; specs: string[]; jira: boolean; score: number; firstAt?: number | null }
export interface Activity {
  date: string; byKey: Record<string, KeyActivity>; unkeyedMinutes: number; sessions: number;
  commits: number; specFiles: number; jira: { ok: boolean; count: number; error?: string };
}

function readEvents(): HookEvent[] {
  const out: HookEvent[] = [];
  for (const f of ['events.jsonl.1', 'events.jsonl']) {
    for (const raw of (readText(path.join(OFFICE_DIR, f)) || '').split(/\r?\n/)) {
      if (!raw.trim()) continue;
      try { const o = JSON.parse(raw); o.t = Date.parse(o.ts); if (o.event && o.t) out.push(o); } catch { /* skip */ }
    }
  }
  return out.sort((a, b) => a.t - b.t);
}

export function sessionSignal(date: string) {
  const from = at(date, '00:00').getTime(); const to = at(addDays(date, 1), '00:00').getTime();
  const bySession = new Map<string | undefined, HookEvent[]>();
  for (const e of readEvents()) {
    if (e.t < from || e.t >= to) continue;
    if (!bySession.has(e.session)) bySession.set(e.session, []);
    bySession.get(e.session)!.push(e);
  }
  const minutes: Record<string, number> = {}; let unkeyed = 0; let sessions = 0;
  const firstLast: Record<string, { first: number; last: number }> = {};
  for (const evs of bySession.values()) {
    const cmd = evs.map((e) => String(e.command || e.skill || '').split(':').pop()).find(Boolean);
    if (cmd && PIPELINE.test(cmd)) continue;
    if (evs.some((e) => e.dir === 'myday' || e.auto)) continue; // Mi día's own claude -p runs (daily, Karen's prep)
    sessions++;
    let key: string | null = null;
    for (let i = 0; i < evs.length; i++) {
      const e = evs[i];
      const k = (e.keys && e.keys[0]) || (e.branchKeys && e.branchKeys[0]);
      if (k && (e.keys || !key)) key = k; // a key typed in a prompt wins over the branch
      const next = evs[i + 1];
      let span = next ? (next.t - e.t) / 60000 : 0;
      if (span > GAP_MIN) span = 0;
      if (e.event === 'UserPromptSubmit') span = Math.max(span, PROMPT_MIN);
      if (!span) continue;
      if (key) {
        minutes[key] = (minutes[key] || 0) + span;
        const fl = firstLast[key] || (firstLast[key] = { first: e.t, last: e.t });
        fl.last = Math.max(fl.last, e.t + span * 60000);
      } else unkeyed += span;
    }
  }
  for (const k of Object.keys(minutes)) minutes[k] = Math.round(minutes[k]);
  return { minutes, unkeyed: Math.round(unkeyed), sessions, firstLast };
}

function repoDirs(): string[] {
  const dirs = [ROOT];
  const base = path.join(ROOT, 'repositories');
  for (const d of listDir(base)) if (d.isDirectory() && fs.existsSync(path.join(base, d.name, '.git'))) dirs.push(path.join(base, d.name));
  return dirs;
}
export async function commitSignal(date: string): Promise<Commit[]> {
  const since = `${date}T00:00:00`; const until = `${addDays(date, 1)}T00:00:00`;
  const seen = new Set<string>(); const commits: Commit[] = [];
  await Promise.all(repoDirs().map(async (dir) => {
    const r = await run('git', ['-c', `safe.directory=${dir.split(path.sep).join('/')}`, '-C', dir, 'log', '--all', '--source', `--since=${since}`, `--until=${until}`,
      `--author=${AUTHOR}`, '--no-merges', '--format=%H%x09%aI%x09%S%x09%s'], { timeout: 20000 });
    if (!r.ok) return;
    for (const line of r.out.split(/\r?\n/)) {
      const [hash, when, ref, ...rest] = line.split('\t'); const subject = rest.join('\t');
      if (!hash || seen.has(hash) || AUTO_COMMIT.test(subject)) continue;
      if (!String(when).startsWith(date)) continue;
      seen.add(hash);
      const key = keysIn(subject)[0] || keysIn(ref)[0] || null;
      commits.push({ key, repo: path.basename(dir), when, subject: sanitize(subject).slice(0, 140) });
    }
  }));
  return commits.sort((a, b) => a.when.localeCompare(b.when));
}

export function specSignal(date: string): { key: string; mtime: number; file: string }[] {
  const from = at(date, '00:00').getTime(); const to = at(addDays(date, 1), '00:00').getTime();
  const out: { key: string; mtime: number; file: string }[] = [];
  const walk = (dir: string, key: string | null) => {
    for (const d of listDir(dir)) {
      const p = path.join(dir, d.name);
      const k = keysIn(d.name)[0] || key;
      if (d.isDirectory()) { if (!d.name.startsWith('.')) walk(p, k); continue; }
      if (!k || !/\.md$/i.test(d.name)) continue;
      try { const m = fs.statSync(p).mtimeMs; if (m >= from && m < to) out.push({ key: k, mtime: m, file: path.relative(ROOT, p).split(path.sep).join('/') }); } catch { /* skip */ }
    }
  };
  walk(path.join(ROOT, 'features'), null);
  return out;
}

export async function jiraSignal(date: string): Promise<{ ok: boolean; keys: string[]; error?: string }> {
  try {
    const me = await myself();
    const issues = await search(`issue in updatedBy("${me.accountId}", "${date}", "${addDays(date, 1)}") ORDER BY updated DESC`, 'summary', 100);
    return { ok: true, keys: issues.map((i) => i.key) };
  } catch (e) { return { ok: false, keys: [], error: (e as Error).message }; }
}

// Summary/status of a set of keys (one JQL; on an unknown key, falls back to one query per key).
export async function describe(keys: string[]): Promise<Record<string, SearchIssue>> {
  const out: Record<string, SearchIssue> = {}; const list = [...new Set(keys)].filter((k) => /^(SED|SSM|SSU)-\d+$/.test(k));
  if (!list.length) return out;
  try { for (const it of await search(`key in (${list.join(',')})`, 'summary,status,issuetype,parent', 100)) out[it.key] = it; }
  catch {
    for (const k of list.slice(0, 20)) { try { const [it] = await search(`key = ${k}`); if (it) out[k] = it; } catch { /* unknown key */ } }
  }
  return out;
}

// Points per key for timestamped items. Items of one group less than 2 minutes apart form a burst (a rebase, a
// batch of generated matrices, a bulk edit): the burst is worth one item, shared by the keys in it. Each key gets at
// most `cap` items' worth.
function burstPoints(items: { key: string; t: number; group: string }[], weight: number, cap = 6): Record<string, number> {
  const pts: Record<string, number> = {};
  const sorted = [...items].sort((a, b) => (a.group + a.t).localeCompare(b.group + b.t) || a.t - b.t);
  let burst: typeof items = [];
  const flush = () => {
    if (!burst.length) return;
    const keys = [...new Set(burst.map((i) => i.key))];
    const each = keys.length > 1 ? weight / keys.length : weight;
    for (const k of keys) pts[k] = Math.min((pts[k] || 0) + each, weight * cap);
    burst = [];
  };
  for (const it of sorted) {
    const last = burst[burst.length - 1];
    if (last && (last.group !== it.group || it.t - last.t > 120000)) flush();
    burst.push(it);
  }
  flush();
  return pts;
}

export async function collectActivity(date: string, { withJira = true }: { withJira?: boolean } = {}): Promise<Activity> {
  const ses = sessionSignal(date);
  const [commits, jiraSig] = await Promise.all([commitSignal(date), withJira ? jiraSignal(date) : { ok: false, keys: [] as string[], error: undefined }]);
  const specs = specSignal(date);
  const byKey: Record<string, KeyActivity> = {};
  const K = (k: string) => byKey[k] || (byKey[k] = { key: k, minutes: 0, commits: [], specs: [], jira: false, score: 0 });
  for (const [k, m] of Object.entries(ses.minutes)) K(k).minutes = m;
  for (const c of commits) if (c.key) K(c.key).commits.push(c);
  for (const s of specs) if (!K(s.key).specs.includes(s.file)) K(s.key).specs.push(s.file);
  for (const k of jiraSig.keys) if (byKey[k]) byKey[k].jira = true;
  const commitPts = burstPoints(commits.filter((c) => c.key).map((c) => ({ key: c.key as string, t: Date.parse(c.when), group: c.repo })), WEIGHTS.commit);
  const specPts = burstPoints(specs.map((f) => ({ key: f.key, t: f.mtime, group: 'specs' })), WEIGHTS.spec, 3);
  for (const a of Object.values(byKey)) {
    a.score = Math.round(a.minutes * WEIGHTS.minute + (commitPts[a.key] || 0) + (a.jira ? WEIGHTS.jira : 0) + (specPts[a.key] || 0));
    const fl = ses.firstLast[a.key];
    const times = [...a.commits.map((c) => Date.parse(c.when)), ...(fl ? [fl.first, fl.last] : [])];
    a.firstAt = times.length ? Math.min(...times) : null;
  }
  return {
    date, byKey, unkeyedMinutes: ses.unkeyed, sessions: ses.sessions,
    commits: commits.length, specFiles: specs.length, jira: { ok: jiraSig.ok, count: jiraSig.keys.length, error: jiraSig.error },
  };
}

// One line per ticket, for the daily prompt and the "why" of each hour block.
export function why(a: KeyActivity): string {
  const parts: string[] = [];
  if (a.minutes) parts.push(`${a.minutes} min en sesiones`);
  if (a.commits.length) parts.push(`${a.commits.length} commit${a.commits.length > 1 ? 's' : ''}`);
  if (a.specs.length) parts.push(`spec (${a.specs.length} archivo${a.specs.length > 1 ? 's' : ''})`);
  if (a.jira) parts.push('actualizado en Jira');
  return parts.join(' · ');
}
