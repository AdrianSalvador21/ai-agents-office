// Jira (read-only, cached): tickets the pipelines touched, recent untouched tickets, the status of each spec's ticket
// and the sprint scope. Credentials come from the same DPAPI file the triage uses (Set-TriageToken.ps1). A
// PowerShell child prints only the Basic auth value; it is kept in memory, never logged and never sent to the browser.
import fs from 'node:fs';
import path from 'node:path';
import type { Scope, SprintRef, Ticket } from '@office/core';
import { readText, sanitize, iso, runPs } from '@office/runner/util';
import { TRIAGE_DIR, POLL_SCRIPT } from './paths.ts';
import { getSpecs } from './specs.ts';
import type { LogTicket } from './pipeline.ts';

const TOKEN_FILE = path.join(TRIAGE_DIR, 'jira-token.xml');
export const JIRA_EVERY_MS = 5 * 60000;
// Default panel scope: current sprint + previous sprint + Error tickets in the backlog (no sprint, not done).
const SPRINT_FIELD = 'customfield_10020';
const MAIN_BOARD = 514;
export const SCOPE_RANK: Record<string, number> = { actual: 3, anterior: 2, fix: 1 };

interface IssueSprint { id: number; name: string; state: string; boardId: number | null; start: string | null; end: string | null }
export interface Issue {
  key: string; summary: string; status: string | null; done: boolean; type: string | null; labels: string[];
  stage: string | null; repo: string | null; updated: string | null; created: string | null; parent: string | null; sprints: IssueSprint[];
}
type ScopeTag = 'actual' | 'anterior' | 'fix';
export interface SprintState { current: SprintRef | null; previous: SprintRef | null; keys: Record<string, ScopeTag>; at: string }
export const jira = {
  state: 'off', reason: 'sin consultar' as string | null, at: null as string | null, issues: [] as Issue[], fresh: [] as Issue[],
  specStatus: {} as Record<string, { status: string | null; type: string | null; parent: string | null }>, sprint: null as SprintState | null,
};
let jiraAuth: string | null = null;

export function jiraBase(): string | null {
  const m = /\$JiraBase\s*=\s*'(https:\/\/[^']+)'/.exec(readText(POLL_SCRIPT) || '');
  return m ? m[1] : null;
}
async function loadAuth(): Promise<string | null> {
  const ps = "$ErrorActionPreference='Stop'; $c = Import-Clixml -Path (Join-Path $env:LOCALAPPDATA 'stratis-triage\\jira-token.xml'); " +
    "$p = '{0}:{1}' -f $c.UserName, $c.GetNetworkCredential().Password; [Console]::Out.Write([Convert]::ToBase64String([Text.Encoding]::UTF8.GetBytes($p)))";
  const r = await runPs(ps, 20000);
  const v = r.out.trim();
  return r.ok && /^[A-Za-z0-9+/=]{8,}$/.test(v) ? v : null;
}
const STAGE_BY_LABEL = [['ia-impl-fallido', 'implementación falló'], ['ia-implementado', 'implementado'], ['ia-dudas-resueltas', 'dudas resueltas'], ['ia-sin-frontend', 'sin frontend'], ['ia-triage', 'triado']];
function shapeIssue(it: any): Issue {
  const f = it.fields || {}; const labels: string[] = (f.labels || []).filter((l: string) => /^ia-/.test(l));
  const hit = STAGE_BY_LABEL.find(([l]) => labels.includes(l));
  const repo = labels.map((l) => /^ia-repo-([\w-]+)$/.exec(l)).find(Boolean);
  return {
    key: it.key, summary: sanitize(String(f.summary || '').slice(0, 140)), status: f.status ? f.status.name : null, done: !!(f.status && f.status.statusCategory && f.status.statusCategory.key === 'done'),
    type: f.issuetype ? f.issuetype.name : null, labels, stage: hit ? hit[1] : null, repo: repo ? repo[1] : null,
    updated: f.updated ? iso(new Date(f.updated)) : null, created: f.created ? iso(new Date(f.created)) : null,
    parent: f.parent && f.parent.key ? f.parent.key : null,
    sprints: Array.isArray(f[SPRINT_FIELD]) ? f[SPRINT_FIELD].filter((s: any) => s && s.id).map((s: any) => ({
      id: s.id, name: sanitize(String(s.name || '')).slice(0, 80), state: s.state, boardId: s.boardId || null,
      start: s.startDate || null, end: s.endDate || null })) : [],
  };
}

// ---------------------------------------------------------------- sprint scope
const sprintOf = (s: IssueSprint | null): SprintRef | null => (s ? { id: s.id, name: s.name, boardId: s.boardId, start: s.start, end: s.end, state: s.state } : null);
function pickSprints(openIssues: Issue[], closedIssues: Issue[]) {
  const all = (list: Issue[]) => list.flatMap((i) => i.sprints || []);
  const active = all(openIssues).filter((s) => s.state === 'active');
  const current = active.find((s) => s.boardId === MAIN_BOARD) || active[0] || null;
  const board = current ? current.boardId : MAIN_BOARD;
  const closed = all(closedIssues).filter((s) => s.state === 'closed' && s.boardId === board && s.end)
    .sort((a, b) => Date.parse(b.end!) - Date.parse(a.end!));
  return { current: sprintOf(current), previous: sprintOf(closed[0] || null) };
}
// Builds { KEY: 'actual' | 'anterior' | 'fix' }; parents and subtasks share the best tag.
function buildScope(issues: Issue[], current: SprintRef | null, previous: SprintRef | null, subtasks: Issue[]): Record<string, ScopeTag> {
  const map: Record<string, ScopeTag> = {};
  const put = (k: string | null, tag: ScopeTag) => { if (k && (!map[k] || SCOPE_RANK[tag] > SCOPE_RANK[map[k]])) map[k] = tag; };
  for (const it of issues) {
    const ids = (it.sprints || []).map((s) => s.id);
    const tag: ScopeTag = current && ids.includes(current.id) ? 'actual' : previous && ids.includes(previous.id) ? 'anterior' : 'fix';
    put(it.key, tag); put(it.parent, tag);
  }
  for (const st of subtasks) if (st.parent && map[st.parent]) put(st.key, map[st.parent]);
  return map;
}

export async function pollJira(): Promise<void> {
  try {
    if (!fs.existsSync(TOKEN_FILE)) { Object.assign(jira, { state: 'off', reason: 'sin token', at: iso(new Date()) }); return; }
    const base = jiraBase(); if (!base) { Object.assign(jira, { state: 'off', reason: 'sin sitio', at: iso(new Date()) }); return; }
    if (!jiraAuth) jiraAuth = await loadAuth();
    if (!jiraAuth) { Object.assign(jira, { state: 'off', reason: 'no se pudo leer el token', at: iso(new Date()) }); return; }
    const auth = jiraAuth;
    const FIELDS = `summary,status,labels,updated,created,issuetype,parent,${SPRINT_FIELD}`;
    // One read-only JQL search (GET), up to `pages` pages. Returns { issues } or { error: status }.
    const search = async (jql: string, pages: number): Promise<{ issues: Issue[]; error?: undefined } | { error: number; issues?: undefined }> => {
      const out: Issue[] = []; let next: string | null = null;
      for (let page = 0; page < pages; page++) {
        const q = `/rest/api/3/search/jql?jql=${encodeURIComponent(jql)}&fields=${FIELDS}&maxResults=100${next ? '&nextPageToken=' + encodeURIComponent(next) : ''}`;
        const r = await fetch(base + q, { headers: { Authorization: 'Basic ' + auth, Accept: 'application/json' }, signal: AbortSignal.timeout(20000) });
        if (!r.ok) return { error: r.status };
        const j = await r.json() as { issues?: unknown[]; nextPageToken?: string; isLast?: boolean };
        for (const it of j.issues || []) out.push(shapeIssue(it));
        next = j.nextPageToken || null; if (!next || j.isLast) break;
      }
      return { issues: out };
    };
    const main = await search('project = SED AND labels in (ia-triage, ia-implementado, ia-impl-fallido, ia-dudas-resueltas) AND updated >= -30d ORDER BY updated DESC', 4);
    if (main.error === 401 || main.error === 403) { jiraAuth = null; Object.assign(jira, { state: 'off', reason: `token rechazado (${main.error})`, at: iso(new Date()) }); return; }
    if (main.error) { Object.assign(jira, { state: 'off', reason: `error ${main.error}`, at: iso(new Date()) }); return; }
    // Recent tickets the triage has not touched yet (not subtasks). Non-fatal.
    const fresh = await search('project = SED AND created >= -14d AND issuetype not in subTaskIssueTypes() AND statusCategory != Done AND (labels is EMPTY OR labels not in (ia-triage)) ORDER BY created DESC', 1);
    // Status of each spec's ticket, in batches of 50 keys. Non-fatal; a batch with an unknown key is skipped.
    const specStatus: typeof jira.specStatus = {};
    const keys = [...new Set(getSpecs().map((s) => s.jira).filter((k): k is string => /^SED-\d+$/.test(k || '')))];
    for (let i = 0; i < keys.length; i += 50) {
      const r = await search(`key in (${keys.slice(i, i + 50).join(',')})`, 1);
      for (const it of r.issues || []) specStatus[it.key] = { status: it.status, type: it.type, parent: it.parent };
    }
    // Sprint scope. Non-fatal: on any error the panel shows everything ("sin datos de sprint").
    let sprint: SprintState | null = null;
    try {
      const open = await search('project = SED AND sprint in openSprints() ORDER BY updated DESC', 1);
      const closed = await search('project = SED AND sprint in closedSprints() AND updated >= -60d ORDER BY updated DESC', 3);
      if (!open.error && !closed.error) {
        const { current, previous } = pickSprints(open.issues!, closed.issues!);
        const ors = [current && `sprint = ${Number(current.id)}`, previous && `sprint = ${Number(previous.id)}`, '(issuetype = Error AND sprint is EMPTY AND statusCategory != Done)'].filter(Boolean);
        const scoped = await search(`project = SED AND (${ors.join(' OR ')}) ORDER BY updated DESC`, 8);
        if (!scoped.error) {
          // Subtasks of in-scope parents that carry no sprint of their own.
          const parents = [...new Set(scoped.issues!.filter((i) => !i.parent).map((i) => i.key))];
          const subs: Issue[] = [];
          for (let i = 0; i < parents.length && i < 200; i += 50) {
            const r = await search(`parent in (${parents.slice(i, i + 50).join(',')})`, 2);
            subs.push(...(r.issues || []));
          }
          sprint = { current, previous, keys: buildScope(scoped.issues!, current, previous, subs), at: iso(new Date()) };
        }
      }
    } catch { sprint = null; }
    Object.assign(jira, { state: 'ok', reason: null, at: iso(new Date()), issues: main.issues, fresh: fresh.issues || jira.fresh || [], specStatus: Object.keys(specStatus).length ? specStatus : jira.specStatus || {}, sprint: sprint || jira.sprint });
  } catch (e) {
    // Only the error kind is logged (never headers or the token); it helps tell a code error from a network one.
    const err = e as Error | undefined;
    console.error(`Jira: ${err && err.name}: ${sanitize(String(err && err.message)).slice(0, 160)}`);
    Object.assign(jira, { state: 'off', reason: err && err.name === 'TimeoutError' ? 'sin respuesta' : 'sin red', at: iso(new Date()) });
  }
}

export function mergeJira(list: LogTicket[]): LogTicket[] {
  if (jira.state !== 'ok') return list;
  const map = new Map(list.map((t) => [t.key, t]));
  for (const it of jira.issues) {
    const t: LogTicket = map.get(it.key) || { key: it.key, stages: [], ts: it.updated as string, pipeline: 'jira' };
    if (it.stage) { t.stage = it.stage; t.status = it.stage.includes('falló') ? 'fail' : it.stage === 'implementado' ? 'ok' : 'info'; if (!t.stages.includes(it.stage)) t.stages.push(it.stage); }
    t.summary = it.summary; t.jiraStatus = it.status as string; t.jiraDone = it.done; t.labels = it.labels; t.type = it.type as string;
    if (it.repo) t.repo = it.repo;
    if (Date.parse(it.updated as string) > Date.parse((t.ts || 0) as string)) t.ts = it.updated as string;
    map.set(it.key, t);
  }
  // Recent tickets without ia-triage: "nuevo" until the triage picks them up.
  for (const it of jira.fresh || []) {
    if (map.has(it.key)) continue;
    map.set(it.key, { key: it.key, stages: ['nuevo'], stage: 'nuevo', status: 'info', ts: (it.created || it.updated) as string, pipeline: 'jira', summary: it.summary, jiraStatus: it.status as string, labels: it.labels, type: it.type as string, repo: it.repo as string });
  }
  return [...map.values()].sort((a, b) => Date.parse(b.ts) - Date.parse(a.ts));
}
// What each ticket is missing, in the order of the pipeline: nuevo → triado → resuelto → spec → pr/implementado, or
// fallido; 'sinfront' when the triage found no frontend work (ia-sin-frontend).
export function phaseOf(t: LogTicket, specKeys: Set<string>): Ticket['phase'] {
  const st = t.stage || '';
  // A ticket closed in Jira needs nothing else, whatever the logs say (e.g. test tickets whose branch is never merged).
  if (t.jiraDone) return 'implementado';
  if (/falló/.test(st)) return 'fallido';
  if (st === 'sin frontend') return 'sinfront';
  if (/^implementado/.test(st)) return t.branch && !/sin push/.test(st) ? 'pr' : 'implementado';
  if (specKeys.has(t.key)) return 'spec';
  if (st === 'dudas resueltas' || (t.labels || []).includes('ia-dudas-resueltas')) return 'resuelto';
  if (st === 'nuevo') return 'nuevo';
  return 'triado';
}

/** Best scope of a set of keys (the ticket, its parent…): null without sprint data, 'fuera' when none is in scope. */
export function scopeOf(...keys: (string | null | undefined)[]): Scope {
  const sp = jira.state === 'ok' ? jira.sprint : null;
  if (!sp) return null;
  let best: ScopeTag | null = null;
  for (const k of keys) { const t = k && sp.keys[k]; if (t && (!best || SCOPE_RANK[t] > SCOPE_RANK[best])) best = t; }
  return best || 'fuera';
}
