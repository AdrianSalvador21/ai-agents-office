// /api/v2: the state of the v2 app (machine, plan usage, runs), each run's log, a Server-Sent Events stream that
// pushes the state whenever it changes, and a token-protected usage probe. Plan usage comes from every console
// conversation (observe) and from the probe; the sweeper marks running runs stale when their machine goes quiet.
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { execFile } from 'node:child_process';
import type { MachineInfo, TeamStatus, V2State } from '@office/core';
import { json, type Req, type Res } from '../util.ts';
import type { Store } from './store.ts';
import { isStale, transition } from './flow.ts';
import { probe, usageFromLine } from './usage.ts';
import { importSessions } from './importer.ts';

const PROBE_COOLDOWN_MS = 60_000;
const SWEEP_EVERY_MS = 30_000;
const PING_EVERY_MS = 25_000;
const IMPORT_EVERY_MS = 5 * 60_000;

export interface V2Options {
  store: Store;
  claudeBin: string | null;
  /** Working directory of the probe (any folder works; the business workspace is used). */
  cwd: string;
  authorized(req: Req): boolean;
  maxConcurrent: number;
  /** Session routes (/api/v2/sessions…), handled before the others. */
  sessions?: { handle(req: Req, res: Res, url: URL): Promise<boolean> };
  /** Flow engine routes (/api/v2/runs…, /api/v2/flows, /api/v2/automation…). */
  engine?: { handle(req: Req, res: Res, url: URL): Promise<boolean> };
  /** Claude Code project folders whose transcripts are imported as sessions. */
  importDirs?: string[];
  /** Where the per-day activity summaries for Mi día go (myday/v2-activity). */
  activityDir?: string;
  /** What this machine is called in the app and for the team (office.config.json → machineName). */
  machineName?: string;
  /** Team sync (F7): its routes and its status in the state. */
  team?: { handle(req: Req, res: Res, url: URL): Promise<boolean>; status(): TeamStatus };
}

/** Local calendar day (YYYY-MM-DD) of an ISO timestamp. */
export function localDay(iso: string): string {
  const d = new Date(iso);
  return `${d.getFullYear()}-${String(d.getMonth() + 1).padStart(2, '0')}-${String(d.getDate()).padStart(2, '0')}`;
}
export interface V2 {
  handle(req: Req, res: Res, url: URL): Promise<boolean>;
  /** Feed every stream-json line of every Claude run here. */
  observe(line: any, source?: string): void;
  /** This machine as the state shows it. */
  machineInfo(): MachineInfo;
  /** Pushes the state to the open pages now. */
  notify(): void;
  start(): void;
  stop(): void;
}

export function createV2({ store, claudeBin, cwd, authorized, maxConcurrent, sessions, engine, importDirs = [], activityDir, team, machineName }: V2Options): V2 {
  /** What was worked on a day: sessions (yours, app and terminal) and flow runs touched that day. */
  const activityOf = (date: string) => ({
    date,
    sessions: store.listSessions({ sources: ['app', 'terminal'], limit: 1000 }).filter((s) => localDay(s.updatedAt) === date || localDay(s.createdAt) === date)
      .map((s) => ({ id: s.id, title: s.title, key: s.key, mode: s.mode, source: s.source, messages: s.messages, updatedAt: s.updatedAt })),
    runs: store.listRuns({ limit: 500 }).filter((r) => localDay(r.updatedAt) === date || localDay(r.createdAt) === date)
      .map((r) => ({ id: r.id, key: r.key, title: r.title, state: r.state, step: r.step, iteration: r.iteration })),
  });
  function writeActivity(): void {
    if (!activityDir) return;
    try {
      fs.mkdirSync(activityDir, { recursive: true });
      for (let i = 0; i < 4; i++) {
        const date = localDay(new Date(Date.now() - i * 86_400_000).toISOString());
        fs.writeFileSync(path.join(activityDir, `${date}.json`), JSON.stringify(activityOf(date), null, 1));
      }
    } catch { /* Mi día just won't see sessions */ }
  }
  const machine: MachineInfo = { name: machineName || os.hostname().toLowerCase(), claudeVersion: null, auth: null, maxConcurrent };
  const clients = new Set<Res>();
  let lastProbe = 0;
  let timers: NodeJS.Timeout[] = [];
  let pushTimer: NodeJS.Timeout | null = null;

  const state = (): V2State => ({
    generatedAt: new Date().toISOString(), machine, usage: store.latestUsage(), runs: store.listRuns({ limit: 100 }),
    sessions: store.listSessions({ sources: ['app', 'terminal'], limit: 60 }),
    team: team ? team.status() : null,
  });

  // Debounced: a burst of writes (a run step logging several lines) becomes one push.
  function pushState(): void {
    if (pushTimer || clients.size === 0) return;
    pushTimer = setTimeout(() => {
      pushTimer = null;
      const msg = `event: state\ndata: ${JSON.stringify(state())}\n\n`;
      for (const res of clients) { try { res.write(msg); } catch { clients.delete(res); } }
    }, 250);
  }

  function observe(o: any, source = 'consola'): void {
    if (!o || typeof o !== 'object') return;
    if (o.type === 'system' && o.subtype === 'init' && o.apiKeySource) {
      const auth = o.apiKeySource === 'none' ? 'plan' : 'apiKey';
      if (machine.auth !== auth) { machine.auth = auth; pushState(); }
      if (o.claude_code_version && machine.claudeVersion !== o.claude_code_version) machine.claudeVersion = o.claude_code_version;
    }
    const u = usageFromLine(o, source);
    if (u) store.recordUsage(u);
  }

  function sweep(): void {
    const now = Date.now();
    for (const run of store.listRuns({ active: true })) {
      if (!isStale(run, now)) continue;
      const t = transition(run, { type: 'lost' }, new Date(now).toISOString());
      if (t.ok) { store.saveRun(t.run); store.log(run.id, 'lost', { step: run.step }, t.run.updatedAt); }
    }
  }

  async function handle(req: Req, res: Res, url: URL): Promise<boolean> {
    if (!url.pathname.startsWith('/api/v2/')) return false;
    if (team && (await team.handle(req, res, url))) return true;
    if (engine && (await engine.handle(req, res, url))) return true;
    if (sessions && (await sessions.handle(req, res, url))) return true;
    const route = url.pathname.slice('/api/v2/'.length);

    if (req.method === 'GET' && route === 'state') { json(res, 200, state()); return true; }
    if (req.method === 'GET' && route === 'activity') {
      const q = url.searchParams.get('date') || '';
      json(res, 200, activityOf(/^\d{4}-\d{2}-\d{2}$/.test(q) ? q : localDay(new Date().toISOString())));
      return true;
    }

    if (req.method === 'GET' && route === 'stream') {
      res.writeHead(200, { 'Content-Type': 'text/event-stream; charset=utf-8', 'Cache-Control': 'no-store', Connection: 'keep-alive', 'X-Accel-Buffering': 'no' });
      res.write(`event: state\ndata: ${JSON.stringify(state())}\n\n`);
      clients.add(res);
      req.on('close', () => { clients.delete(res); });
      return true;
    }

    const log = /^runs\/([\w-]{1,80})\/log$/.exec(route);
    if (req.method === 'GET' && log) {
      const run = store.getRun(log[1]);
      if (!run) { json(res, 404, { error: 'No existe esa corrida' }); return true; }
      json(res, 200, { run, log: store.logOf(run.id) }); return true;
    }

    if (req.method === 'POST' && route === 'usage/probe') {
      if (!authorized(req)) { json(res, 403, { error: 'Falta el token. Abre la URL que imprimió el servidor.' }); return true; }
      if (!claudeBin) { json(res, 409, { error: 'No se encontró el CLI de claude en esta máquina' }); return true; }
      if (Date.now() - lastProbe < PROBE_COOLDOWN_MS) { json(res, 429, { error: 'Espera un minuto entre consultas', usage: store.latestUsage() }); return true; }
      lastProbe = Date.now();
      const ran = await probe(claudeBin, cwd, (o) => observe(o, 'sondeo'));
      json(res, ran ? 200 : 502, ran ? { usage: store.latestUsage() } : { error: 'No se pudo consultar a Claude' });
      return true;
    }

    json(res, 404, { error: 'No encontrado' });
    return true;
  }

  function start(): void {
    store.onChange(() => pushState());
    if (claudeBin) {
      execFile(claudeBin, ['--version'], { windowsHide: true, timeout: 15_000 }, (err, out) => {
        const m = /(\d+\.\d+\.\d+)/.exec(String(out || ''));
        if (!err && m) { machine.claudeVersion = m[1]; pushState(); }
      });
    }
    if (process.env.ANTHROPIC_API_KEY) machine.auth = 'apiKey';
    let importing = false;
    const runImport = async () => {
      if (importing) return; importing = true;
      try { const n = await importSessions(store, importDirs); if (n) console.log(`Sesiones importadas de Claude Code: ${n}`); }
      catch (err) { console.log('No se pudieron importar sesiones:', (err as Error).message); }
      finally { importing = false; writeActivity(); }
    };
    if (importDirs.length) setTimeout(() => { void runImport(); }, 3000).unref();
    timers = [
      setInterval(() => { void runImport(); }, IMPORT_EVERY_MS),
      setInterval(sweep, SWEEP_EVERY_MS),
      setInterval(() => { for (const res of clients) { try { res.write(': ping\n\n'); } catch { clients.delete(res); } } }, PING_EVERY_MS),
    ];
    for (const t of timers) t.unref();
  }
  function stop(): void {
    for (const t of timers) clearInterval(t);
    for (const res of clients) { try { res.end(); } catch { /* closed */ } }
    clients.clear();
  }

  return { handle, observe, start, stop, machineInfo: () => machine, notify: pushState };
}

/** Where the local store lives. */
export const storeFile = (stateDir: string): string => path.join(stateDir, 'office-v2.db');
