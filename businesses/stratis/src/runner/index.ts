// The Stratis business as the runner sees it: the /api/summary data (triage + AutoImpl pipelines, specs, Jira,
// sprint scope, automation switches), its routes (/api/automation, /api/pr, /api/specs, /api/runs, /api/myday/*),
// the skills the Consola may run, Karen, and the Jira / scheduled-task pollers.
// Reads (never writes) the pipelines' local files and the workspace; the only writes are POST /api/automation
// (token) and Mi día's (token; the automatic Tempo worklogs live in myday/hours.ts).
import fs from 'node:fs';
import path from 'node:path';
import type { BusinessRunner, LiveRules } from '@office/runner/business';
import { mergeFeed, bare } from '@office/runner/live';
import { readJson, iso, send, sendJson } from '@office/runner/util';
import { STRATIS_WORKSPACE, ROOT, TRIAGE_DIR } from './paths.ts';
import { counters, getPr, getRuns, tickets } from './pipeline.ts';
import { getSpecs } from './specs.ts';
import { jira, JIRA_EVERY_MS, jiraBase, mergeJira, phaseOf, pollJira, scopeOf } from './jira.ts';
import { automation, logAction, pollTask, setAutomation, TASK_EVERY_MS, type Action, type Target } from './automation.ts';
import { KAREN } from './personas.ts';
import { createMyDay } from './myday/api.ts';
import { stratisFlow } from './flow.ts';

// Runnable skills (fixed allowlist) and the character that runs each one.
const RUNNABLE: Record<string, string> = {
  'stratis-sprint': 'sprint',
  'stratis-spec': 'specwriter',
  'stratis-generate-task': 'taskwriter',
  'stratis-spec-impl': 'implementer',
  'stratis-ecosystem-impact': 'ecosystem',
  'stratis-qa-matrix': 'qamatrix',
  'stratis-qa-automate': 'qaauto',
  'stratis-log-hours': 'hours',
  'stratis-triage': 'triage',
};

const LIVE: LiveRules = {
  charFor: (name) => {
    const n = bare(name);
    if (/investigator/.test(n)) return 'investigator';
    if (/reviewer/.test(n)) return 'reviewer';
    if (/^stratis-(spec|generate-task|sprint)$/.test(n)) return 'specwriter';
    if (/^stratis-triage$/.test(n)) return 'triage';
    if (/^stratis-(autoimpl|spec-impl)$/.test(n)) return 'autoimpl';
    return '';
  },
  pipelineCmds: /^(stratis-triage|stratis-autoimpl)$/,
  feedAgents: /^stratis-/,
};

const JSON_TYPE = 'application/json; charset=utf-8';
let myday: ReturnType<typeof createMyDay> | null = null;

export const stratis: BusinessRunner = {
  id: 'stratis',
  label: 'Stratis',
  workspace: STRATIS_WORKSPACE,
  cwd: ROOT,
  live: LIVE,
  runnable: RUNNABLE,
  flow: stratisFlow,
  personas: { karen: KAREN },

  summary({ live, feed }) {
    const { archives, events, active } = getRuns();
    const state = readJson(path.join(TRIAGE_DIR, 'state.json'));
    const all = mergeFeed(events, feed);
    const sp = jira.state === 'ok' ? jira.sprint : null;
    const parentOf: Record<string, string> = {};
    for (const it of [...jira.issues, ...(jira.fresh || [])]) if (it.parent) parentOf[it.key] = it.parent;
    const specs = getSpecs().map((s) => {
      const js = s.jira ? jira.specStatus[s.jira] : undefined;
      return { ...s, jiraStatus: js ? js.status : null, scope: scopeOf(s.jira, js && js.parent, s.parentKey) };
    });
    const specKeys = new Set(specs.map((s) => s.jira).filter((k): k is string => !!k));
    const tks = mergeJira(tickets(events)).map((t) => ({ ...t, phase: phaseOf(t, specKeys), scope: scopeOf(t.key, parentOf[t.key]) }));
    const count = (list: { scope: string | null }[], ok: string[]) => list.filter((x) => ok.includes(x.scope as string)).length;
    const sprintInfo = sp ? {
      state: 'ok' as const, current: sp.current, previous: sp.previous, at: sp.at, size: Object.keys(sp.keys).length,
      tickets: { total: tks.length, scope: count(tks, ['actual', 'anterior', 'fix']), actual: count(tks, ['actual']) },
      specs: { total: specs.length, scope: count(specs, ['actual', 'anterior', 'fix']), actual: count(specs, ['actual']) },
    } : { state: 'off' as const, reason: jira.state === 'ok' ? 'sin datos de sprint' : 'Jira sin conexión' };
    const daily = state ? { date: state.date || null, count: state.dailyCount ?? null } : null;
    return {
      jiraUrl: jiraBase(),
      counters: counters(events), events: all, tickets: tks, active,
      cycleRunning: fs.existsSync(path.join(TRIAGE_DIR, 'poll.lock')),
      daily, autoimplRuns: archives, specs, live,
      jira: { state: jira.state, reason: jira.reason, at: jira.at, count: jira.issues.length, fresh: (jira.fresh || []).length },
      sprint: sprintInfo,
      automation: automation(),
    };
  },

  async handle(req, res, url, ctx) {
    const p = url.pathname;
    if (p === '/api/myday' || p.startsWith('/api/myday/')) {
      myday ??= createMyDay(ctx);
      await myday.handle(req, res, url);
      return true;
    }
    if (p === '/api/automation') {
      // Same protection as the Consola: token + the runner's host/origin checks. Only two targets and two fixed actions.
      const reply = (code: number, obj: unknown) => send(res, code, JSON.stringify(obj), JSON_TYPE);
      if (req.method !== 'POST') { reply(405, { error: 'Usa POST.' }); return true; }
      if (!ctx.authorized(req)) { reply(403, { error: 'Falta el token de la consola. Abre la URL que imprimió el servidor.' }); return true; }
      let b: any; try { b = await ctx.readBody(req); } catch { reply(400, { error: 'Solicitud inválida.' }); return true; }
      const target = b && b.target; const action = b && b.action;
      if (!['triage', 'autoimpl'].includes(target) || !['pause', 'resume'].includes(action)) { reply(400, { error: 'Acción no permitida.' }); return true; }
      const r = await setAutomation(target as Target, action as Action);
      logAction(target, action, r.ok ? 'ok' : 'error', r.ok ? undefined : r.error);
      reply(r.ok ? 200 : 500, r.ok ? { ok: true, automation: automation() } : { error: r.error });
      return true;
    }
    // The rest are read-only: other methods fall through to the runner's 405.
    if (req.method !== 'GET' && req.method !== 'HEAD') return false;
    if (p === '/api/pr') {
      const key = String(url.searchParams.get('key') || '');
      if (!/^SED-\d{1,6}$/.test(key)) { send(res, 400, JSON.stringify({ error: 'Clave inválida.' }), JSON_TYPE); return true; }
      const pr = getPr(key);
      if (pr) sendJson(res, pr); else send(res, 404, JSON.stringify({ error: 'No hay texto de PR para ' + key }), JSON_TYPE);
      return true;
    }
    if (p === '/api/specs') { sendJson(res, { generatedAt: iso(new Date()), specs: getSpecs() }); return true; }
    if (p === '/api/runs') {
      const { events, archives, active } = getRuns();
      sendJson(res, { generatedAt: iso(new Date()), active, triage: events.filter((e) => e.pipeline === 'triage'), autoimpl: events.filter((e) => e.pipeline === 'autoimpl'), autoimplArchives: archives });
      return true;
    }
    return false;
  },

  start() {
    pollJira(); setInterval(pollJira, JIRA_EVERY_MS).unref();
    pollTask(); setInterval(pollTask, TASK_EVERY_MS).unref();
  },
};
