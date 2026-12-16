// The team phase: this machine signs in to the team's Firebase project with the person's Google account and keeps
// three things there — its presence (machine, plan usage, active runs), its runs (summaries) and its sessions (in
// full, in chunks), so teammates see them. Only what changed is written, and at most every two minutes, to stay inside
// Firestore's free daily quota. Off until office.config.json has a "team" section; local work never depends on it.
import fs from 'node:fs';
import path from 'node:path';
import type { MachineInfo, TeamMember, TeamStatus } from '@office/core';
import { json, type Req, type Res } from '../../util.ts';
import type { Store } from '../store.ts';
import { chunk, Firestore, refresh, signInWithGoogle, type FirebaseConfig, type FirebaseSession } from './firestore.ts';
import { authUrl, exchange, newPkce, type OAuthClient, type Pkce } from './oauth.ts';

export interface TeamConfig { firebase: FirebaseConfig; oauth: OAuthClient }
const SYNC_EVERY_MS = 2 * 60_000;
const MAX_SESSIONS_PER_SYNC = 15;

export const docId = (email: string) => email.toLowerCase().replace(/[^a-z0-9]/g, '_');

export function readTeamConfig(raw: unknown): TeamConfig | null {
  const t = raw && typeof raw === 'object' ? (raw as { team?: any }).team : null;
  if (!t || !t.firebase || !t.oauth) return null;
  const ok = (s: unknown) => typeof s === 'string' && s.length > 3 && !/[<>]/.test(s); // the example's placeholders do not count
  if (!ok(t.firebase.apiKey) || !ok(t.firebase.projectId) || !ok(t.oauth.clientId) || !ok(t.oauth.clientSecret)) return null;
  return { firebase: { apiKey: t.firebase.apiKey, projectId: t.firebase.projectId }, oauth: { clientId: t.oauth.clientId, clientSecret: t.oauth.clientSecret } };
}

export interface TeamOptions {
  store: Store; config: TeamConfig | null; stateDir: string; origin: string;
  machine: () => MachineInfo; authorized(req: Req): boolean;
  onChange(): void;
}

export function createTeam(o: TeamOptions) {
  const authFile = path.join(o.stateDir, 'team-auth.json');
  const marksFile = path.join(o.stateDir, 'team-sync.json');
  const redirectUri = `${o.origin}/api/v2/team/callback`;
  let session: FirebaseSession | null = (() => { try { return JSON.parse(fs.readFileSync(authFile, 'utf8')); } catch { return null; } })();
  let marks: { runs: string; sessions: string } = (() => { try { return JSON.parse(fs.readFileSync(marksFile, 'utf8')); } catch { return { runs: '', sessions: '' }; } })();
  let pkce: Pkce | null = null;
  let members: TeamMember[] = [];
  let lastSync: string | null = null;
  let error: string | null = null;
  let syncing = false;
  let timer: NodeJS.Timeout | null = null;

  const save = () => { try { if (session) fs.writeFileSync(authFile, JSON.stringify(session)); else fs.rmSync(authFile, { force: true }); } catch { /* next time */ } };
  async function token(): Promise<string> {
    if (!o.config || !session) throw new Error('sin sesión del equipo');
    if (session.expiresAt - Date.now() < 5 * 60_000) { session = await refresh(o.config.firebase, session); save(); }
    return session.idToken;
  }
  const db = () => new Firestore(o.config!.firebase, token);

  function status(): TeamStatus {
    return { configured: !!o.config, signedIn: session ? session.email : null, members, lastSync, error };
  }

  async function sync(): Promise<void> {
    if (!o.config || !session || syncing) return;
    syncing = true;
    try {
      const me = session.email; const m = o.machine(); const u = o.store.latestUsage();
      const runs = o.store.listRuns({ limit: 200 });
      const writes: { path: string; data: Record<string, unknown> }[] = [{
        path: `members/${docId(me)}`,
        data: { email: me, machine: m.name, auth: m.auth, claudeVersion: m.claudeVersion, fiveHour: u?.fiveHour?.pct ?? null, sevenDay: u?.sevenDay?.pct ?? null,
          activeRuns: runs.filter((r) => ['queued', 'running', 'awaiting', 'paused'].includes(r.state)).length, updatedAt: new Date().toISOString() },
      }];
      const changedRuns = runs.filter((r) => r.updatedAt > marks.runs);
      for (const r of changedRuns) writes.push({ path: `runs/${r.id}`, data: { owner: me, key: r.key, title: r.title, state: r.state, step: r.step, route: r.route, repo: r.repo, iteration: r.iteration, reason: r.reason, machine: r.machine, updatedAt: r.updatedAt } });
      const changedSessions = o.store.listSessions({ sources: ['app', 'terminal'], limit: 500 }).filter((s) => s.updatedAt > marks.sessions)
        .sort((a, b) => a.updatedAt.localeCompare(b.updatedAt)).slice(0, MAX_SESSIONS_PER_SYNC);
      for (const s of changedSessions) {
        const pieces = chunk(o.store.messagesOf(s.id).map((x) => ({ role: x.role, text: x.text, ts: x.ts })));
        writes.push({ path: `sessions/${s.id}`, data: { owner: me, title: s.title, key: s.key, mode: s.mode, source: s.source, messages: s.messages, chunks: pieces.length, updatedAt: s.updatedAt } });
        pieces.forEach((p, n) => writes.push({ path: `sessions/${s.id}/chunks/${n}`, data: { owner: me, n, messages: p } }));
      }
      await db().commit(writes);
      if (changedRuns.length) marks.runs = changedRuns.map((r) => r.updatedAt).sort().pop()!;
      if (changedSessions.length) marks.sessions = changedSessions[changedSessions.length - 1].updatedAt;
      fs.writeFileSync(marksFile, JSON.stringify(marks));
      members = (await db().list('members')).map((d) => d.data as unknown as TeamMember).sort((a, b) => a.email.localeCompare(b.email));
      lastSync = new Date().toISOString(); error = null;
    } catch (err) {
      error = (err as Error).message.slice(0, 200);
    } finally { syncing = false; o.onChange(); }
  }

  async function handle(req: Req, res: Res, url: URL): Promise<boolean> {
    if (!url.pathname.startsWith('/api/v2/team')) return false;
    const route = url.pathname.slice('/api/v2/team'.length);
    if (req.method === 'GET' && (route === '' || route === '/')) { json(res, 200, status()); return true; }
    if (req.method === 'GET' && route === '/callback') {
      const code = url.searchParams.get('code'); const st = url.searchParams.get('state');
      let msg = 'Listo: esta máquina ya está conectada al equipo. Puedes cerrar esta pestaña.';
      try {
        if (!o.config || !pkce || !code || st !== pkce.state) throw new Error('El inicio de sesión no coincide; vuelve a intentarlo desde Uso y equipo.');
        const idToken = await exchange(o.config.oauth, redirectUri, code, pkce.verifier);
        session = await signInWithGoogle(o.config.firebase, idToken); save(); pkce = null;
        void sync();
      } catch (err) { msg = (err as Error).message; }
      res.writeHead(200, { 'Content-Type': 'text/html; charset=utf-8', 'Cache-Control': 'no-store' });
      res.end(`<!doctype html><meta charset="utf-8"><title>Agent Office</title><body style="font:16px system-ui;background:#0B0B0C;color:#EDEDEF;padding:48px">${msg.replace(/[<>&]/g, '')}</body>`);
      return true;
    }
    if (req.method !== 'POST') { json(res, 405, { error: 'Método no permitido.' }); return true; }
    if (!o.authorized(req)) { json(res, 403, { error: 'Falta el token.' }); return true; }
    if (route === '/login') {
      if (!o.config) { json(res, 409, { error: 'Falta la sección "team" en office.config.json (ver docs/rediseno/firebase-setup.md).' }); return true; }
      pkce = newPkce();
      json(res, 200, { url: authUrl(o.config.oauth, redirectUri, pkce) }); return true;
    }
    if (route === '/logout') { session = null; save(); members = []; o.onChange(); json(res, 200, status()); return true; }
    if (route === '/sync') { await sync(); json(res, 200, status()); return true; }
    json(res, 404, { error: 'Ruta desconocida.' }); return true;
  }

  function start() { if (o.config) { timer = setInterval(() => { void sync(); }, SYNC_EVERY_MS); timer.unref(); setTimeout(() => { void sync(); }, 5000).unref(); } }
  function stop() { if (timer) clearInterval(timer); }
  return { handle, status, sync, start, stop };
}
