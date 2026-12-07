// Live sessions from Claude Code hook events. hooks/office-event.ts appends sanitized lines to
// %LOCALAPPDATA%\stratis-office\events.jsonl; this module turns the last two days into sessions, active agents and
// skills, plus feed lines for the events list.
import path from 'node:path';
import type { Live, LiveSession, OfficeEvent, Status } from '@office/core';
import type { LiveRules } from './business.ts';
import { OFFICE_STATE_DIR } from './config.ts';
import { readText, sanitize, iso } from './util.ts';

const LIVE_WINDOW_MS = 2 * 24 * 3600 * 1000;
const AGENT_EXPIRE_MS = 30 * 60000;
const SKILL_ACTIVE_MS = 20 * 60000;

/** One hook line (only the fields the hook is allowed to store) plus its parsed time. */
interface HookEvent {
  ts: string; t: number; event: string; session?: string; tool?: string; skill?: string; agent?: string; agentId?: string;
  command?: string; source?: string; reason?: string; dir?: string; entry?: string; keys?: string[]; branchKeys?: string[]; auto?: string;
}
interface SessionAcc {
  id: string; started: number | null; ended: number | null; last: number; entry: string | null; dir: string | null;
  first: string | null; current: { name: string; since: number } | null;
  agents: { key: string; agent: string; since: number; last: number }[];
}

export const bare = (s: string | null | undefined): string => String(s || '').replace(/^\//, '').split(':').pop() || '';

export function readOfficeEvents(): HookEvent[] {
  const cutoff = Date.now() - LIVE_WINDOW_MS; const out: HookEvent[] = [];
  for (const f of ['events.jsonl.1', 'events.jsonl']) {
    const text = readText(path.join(OFFICE_STATE_DIR, f)); if (!text) continue;
    for (const raw of text.split(/\r?\n/)) {
      if (!raw.trim()) continue;
      try { const o = JSON.parse(raw); const t = Date.parse(o.ts); if (o && o.event && t >= cutoff) { o.t = t; out.push(o); } } catch { /* bad line */ }
    }
  }
  return out.sort((a, b) => a.t - b.t);
}

export function buildLive(rules: LiveRules): { live: Live; feed: OfficeEvent[] } {
  const charFor = rules.charFor;
  const evs = readOfficeEvents(); const now = Date.now();
  const sessions = new Map<string, SessionAcc>(); const feed: OfficeEvent[] = []; const recentStops: Live['recentAgentStops'] = [];
  const S = (id: string): SessionAcc => {
    let s = sessions.get(id);
    if (!s) { s = { id, started: null, ended: null, last: 0, entry: null, dir: null, first: null, current: null, agents: [] }; sessions.set(id, s); }
    return s;
  };
  for (const e of evs) {
    const s = S(e.session || '?'); s.last = Math.max(s.last, e.t);
    if (e.entry) s.entry = e.entry;
    if (e.dir) s.dir = sanitize(e.dir);
    const add = (label: string, detail: string, status: Status, chars?: string) => feed.push({ ts: iso(new Date(e.t)), pipeline: 'sesiones', kind: 'note', key: null, status, label, detail: sanitize(detail), meta: {}, chars: chars || '' });
    switch (e.event) {
      case 'SessionStart': s.started = e.t; s.ended = null; add('Sesión iniciada', `sesión ${s.id}${e.source ? ' · ' + e.source : ''}`, 'info'); break;
      case 'SessionEnd': s.ended = e.t; s.current = null; s.agents = []; add('Sesión terminada', `sesión ${s.id}${e.reason ? ' · ' + e.reason : ''}`, 'info'); break;
      case 'UserPromptSubmit': if (e.command) { if (!s.first) s.first = bare(e.command); s.current = { name: bare(e.command), since: e.t }; add(`/${bare(e.command)} en curso`, `sesión ${s.id}`, 'info', charFor(e.command)); } break;
      case 'PreToolUse':
        if (e.tool === 'Skill' && e.skill) { if (!s.first) s.first = bare(e.skill); s.current = { name: bare(e.skill), since: e.t }; add(`Skill ${bare(e.skill)} en curso`, `sesión ${s.id}`, 'info', charFor(e.skill)); }
        if (e.tool === 'Agent' && e.agent) s.agents.push({ key: 'pre:' + e.t, agent: e.agent, since: e.t, last: e.t });
        break;
      case 'SubagentStart': {
        const i = s.agents.findIndex((a) => a.key.startsWith('pre:') && a.agent === e.agent);
        if (i >= 0) s.agents.splice(i, 1);
        s.agents.push({ key: 'id:' + (e.agentId || e.t), agent: e.agent || 'general-purpose', since: e.t, last: e.t });
        // Only the business's named subagents go to the feed; generic helpers would flood it.
        if (rules.feedAgents.test(e.agent || '')) add(`Subagente ${e.agent} trabajando`, `sesión ${s.id}`, 'info', charFor(e.agent || '')); break;
      }
      case 'SubagentStop': {
        let i = s.agents.findIndex((a) => a.key === 'id:' + e.agentId);
        if (i < 0) i = s.agents.findIndex((a) => a.agent === e.agent);
        const a = i >= 0 ? s.agents.splice(i, 1)[0] : null;
        const name = e.agent || (a && a.agent) || 'subagente';
        recentStops.push({ agent: name, session: s.id, at: iso(new Date(e.t)) });
        if (rules.feedAgents.test(name)) add(`Subagente ${name} terminó`, `sesión ${s.id}`, 'ok', charFor(name)); break;
      }
      case 'PostToolUse': if (e.tool === 'Agent') { const i = s.agents.findIndex((a) => a.key.startsWith('pre:') && a.agent === e.agent); if (i >= 0) s.agents.splice(i, 1); } break;
      default: break;
    }
  }
  const list: LiveSession[] = [...sessions.values()].map((s) => {
    const alive = !s.ended && now - s.last < AGENT_EXPIRE_MS;
    const kind: LiveSession['kind'] = s.first && rules.pipelineCmds.test(s.first) ? 'pipeline' : s.entry === 'sdk-cli' ? 'headless' : 'interactive';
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
      activeSkills: list.filter((s) => s.current).map((s) => ({ skill: s.current!.name, session: s.id, kind: s.kind, since: s.current!.since })),
      recentAgentStops: recentStops.filter((r) => now - Date.parse(r.at) < 10 * 60000),
    },
    feed,
  };
}

const byTsDesc = (a: OfficeEvent, b: OfficeEvent) => Date.parse(b.ts) - Date.parse(a.ts);
/** Session lines are frequent; they keep their own quota so the business's history is not pushed out. */
export function mergeFeed(events: OfficeEvent[], feed: OfficeEvent[]): OfficeEvent[] {
  return [...events.slice(0, 60), ...[...feed].sort(byTsDesc).slice(0, 40)].sort(byTsDesc);
}
