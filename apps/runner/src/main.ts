// Adrian's Office — the runner: local HTTP server of the office. Zero runtime dependencies besides tsx.
//   npm start            -> http://127.0.0.1:4173 (serves the built web app from apps/web/dist)
//   npm run dev          -> runner + Vite; open http://127.0.0.1:5173 (Vite proxies /api here)
// The runner owns the host/origin checks, the console token, the Consola, live sessions, the library and static
// files; everything business-specific (data, routes, skills, personas, pollers) comes from the business.
import http from 'node:http';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { stratis } from '@office/business-stratis/runner';
import type { Summary } from '@office/core';
import type { BusinessRunner, RequestContext } from './business.ts';
import { OFFICE_ROOT, OFFICE_STATE_DIR, readConfig } from './config.ts';
import { createConsole, readSkillMeta } from './console.ts';
import { buildLive } from './live.ts';
import { createLibrary, prefetch as prefetchBooks } from './library/library.ts';
import { iso, send, sendJson } from './util.ts';
import { SqliteStore } from './v2/store.ts';
import { createV2, storeFile } from './v2/api.ts';
import { createSessions } from './v2/sessions.ts';
import { projectDirs } from './v2/importer.ts';
import { createEngine } from './v2/engine/engine.ts';
import { createTeam, readTeamConfig } from './v2/team/sync.ts';

const PORT = Number(process.env.PORT) || 4173;
const HOST = '127.0.0.1';
const ORIGIN = `http://${HOST}:${PORT}`;
const VITE_URL = 'http://127.0.0.1:5173';
// Vite dev server origins (its proxy rewrites Host but forwards the browser's Origin). Comma list; empty = none.
const DEV_ORIGINS = (process.env.OFFICE_DEV_ORIGINS ?? 'http://127.0.0.1:5173,http://localhost:5173')
  .split(',').map((s) => s.trim()).filter(Boolean);
const ALLOWED_ORIGINS = new Set([ORIGIN, ...DEV_ORIGINS]);
const DIST = path.join(OFFICE_ROOT, 'apps', 'web', 'dist');

const business: BusinessRunner = stratis;
fs.mkdirSync(OFFICE_STATE_DIR, { recursive: true });
const store = new SqliteStore(storeFile(OFFICE_STATE_DIR));
const MACHINE = (() => { const n = (readConfig() as { machineName?: unknown }).machineName; return typeof n === 'string' && /^[\w.-]{1,40}$/.test(n) ? n : os.hostname().toLowerCase(); })();
const konsole = createConsole({
  root: business.cwd, stateDir: OFFICE_STATE_DIR, runnable: business.runnable, personas: business.personas,
  observe: (line) => v2.observe(line),
});
const sessions = createSessions({
  store, claudeBin: konsole.claudeBin, root: business.cwd, skillTools: (skill) => readSkillMeta(business.cwd, skill).tools,
  observe: (line) => v2.observe(line), authorized: konsole.authorized, readBody: konsole.readBody, maxRunning: 3,
});
const engine = business.flow && business.workspace ? createEngine({
  store, fb: business.flow, claudeBin: konsole.claudeBin, workspace: business.workspace, stateDir: OFFICE_STATE_DIR,
  machine: MACHINE, observe: (line) => v2.observe(line), authorized: konsole.authorized, readBody: konsole.readBody,
}) : undefined;
const team = createTeam({
  store, config: readTeamConfig(readConfig()), stateDir: OFFICE_STATE_DIR, origin: ORIGIN,
  machine: () => v2.machineInfo(), authorized: konsole.authorized, onChange: () => v2.notify(),
});
const v2 = createV2({
  store, claudeBin: konsole.claudeBin, cwd: business.cwd, authorized: konsole.authorized, maxConcurrent: 3, sessions, engine,
  importDirs: business.workspace ? projectDirs(business.workspace) : [],
  activityDir: path.join(OFFICE_STATE_DIR, 'myday', 'v2-activity'), team, machineName: MACHINE,
});
const ctx: RequestContext = { authorized: konsole.authorized, readBody: konsole.readBody };
const library = createLibrary(ctx);

async function getSummary(): Promise<Summary> {
  const { live, feed } = buildLive(business.live);
  return { generatedAt: iso(new Date()), source: 'real', ...(await business.summary({ live, feed })) };
}

// ---------------------------------------------------------------- static files (the built web app)
const TYPES: Record<string, string> = {
  '.html': 'text/html; charset=utf-8', '.js': 'text/javascript; charset=utf-8', '.mjs': 'text/javascript; charset=utf-8',
  '.css': 'text/css; charset=utf-8', '.json': 'application/json', '.map': 'application/json', '.svg': 'image/svg+xml',
  '.png': 'image/png', '.jpg': 'image/jpeg', '.webp': 'image/webp', '.ico': 'image/x-icon', '.woff2': 'font/woff2',
  '.txt': 'text/plain; charset=utf-8', '.glb': 'model/gltf-binary',
};
const NO_BUILD = `<!doctype html><html lang="es"><head><meta charset="utf-8"><title>Adrian's Office</title>
<style>body{font:16px/1.5 system-ui,sans-serif;max-width:40rem;margin:4rem auto;padding:0 1rem;color:#222;background:#fafafa}code{background:#eee;padding:.1rem .3rem;border-radius:4px}</style></head>
<body><h1>Adrian's Office</h1><p>La app web todavía no está compilada (no existe <code>apps/web/dist</code>).</p>
<ul><li>Para usarla desde este servidor: corre <code>npm run build</code> y recarga.</li>
<li>Para desarrollar: corre <code>npm run dev</code> y abre la URL de Vite que imprime el runner (<code>${VITE_URL}/?k=…</code>).</li></ul>
<p>La API sigue disponible en <code>/api/…</code>.</p></body></html>`;

function serveStatic(res: http.ServerResponse, p: string): void {
  if (!fs.existsSync(path.join(DIST, 'index.html'))) {
    if (p.startsWith('/api/')) return send(res, 404, 'No encontrado', 'text/plain; charset=utf-8');
    return send(res, 200, NO_BUILD, 'text/html; charset=utf-8');
  }
  const file = path.normalize(path.join(DIST, p === '/' ? 'index.html' : p));
  if (!file.startsWith(DIST + path.sep)) return send(res, 403, 'Forbidden', 'text/plain');
  fs.readFile(file, (err, buf) => {
    if (!err) return send(res, 200, buf, TYPES[path.extname(file).toLowerCase()] || 'application/octet-stream');
    // SPA: unknown non-API paths get the app shell; unknown API paths and missing assets stay 404.
    if (p.startsWith('/api/') || p.startsWith('/assets/')) return send(res, 404, 'No encontrado', 'text/plain; charset=utf-8');
    fs.readFile(path.join(DIST, 'index.html'), (e2, html) => {
      if (e2) return send(res, 404, 'No encontrado', 'text/plain; charset=utf-8');
      send(res, 200, html, TYPES['.html']);
    });
  });
}

// ---------------------------------------------------------------- server
const server = http.createServer(async (req, res) => {
  // Only this exact host and known origins (blocks DNS rebinding and cross-site calls).
  if (req.headers.host !== `${HOST}:${PORT}`) return send(res, 403, 'Host no permitido', 'text/plain; charset=utf-8');
  if (req.headers.origin && !ALLOWED_ORIGINS.has(req.headers.origin)) return send(res, 403, 'Origen no permitido', 'text/plain; charset=utf-8');
  let url: URL;
  try { url = new URL(req.url || '/', ORIGIN); } catch { return send(res, 400, 'Bad request', 'text/plain'); }
  if (url.pathname.startsWith('/api/v2/')) {
    try { await v2.handle(req, res, url); } catch (err) { send(res, 500, JSON.stringify({ error: String((err as Error)?.message) }), 'application/json'); }
    return;
  }
  if (url.pathname.startsWith('/api/console/')) { await konsole.handle(req, res, url); return; }
  if (url.pathname === '/api/library' || url.pathname.startsWith('/api/library/')) { await library.handle(req, res, url); return; }
  try {
    if (await business.handle(req, res, url, ctx)) return;
  } catch (err) {
    return send(res, 500, JSON.stringify({ error: String((err as Error)?.message) }), 'application/json');
  }
  if (req.method !== 'GET' && req.method !== 'HEAD') return send(res, 405, 'Solo lectura', 'text/plain; charset=utf-8');
  let p: string;
  try { p = decodeURIComponent(url.pathname); } catch { return send(res, 400, 'Bad request', 'text/plain'); }
  if (p === '/api/summary') {
    try { return sendJson(res, await getSummary()); } catch (err) { return send(res, 500, JSON.stringify({ error: String((err as Error)?.message) }), 'application/json'); }
  }
  serveStatic(res, p);
});

business.start();
v2.start();
team.start();
setTimeout(() => { prefetchBooks(); }, 5000).unref(); // bookshelf: download the catalog once, in the background

server.listen(PORT, HOST, () => {
  console.log(`Adrian's Office en ${ORIGIN}  (solo local; Ctrl+C para salir)`);
  console.log(`Workspace de ${business.label}: ${business.workspace || `(no encontrado: los datos de ${business.label} saldrán vacíos)`}`);
  console.log(`Abre esta URL (incluye el token de la consola, válido mientras este proceso siga vivo):`);
  console.log(`  ${ORIGIN}/?k=${konsole.token}`);
  console.log(`  modo desarrollo (npm run dev): ${VITE_URL}/?k=${konsole.token}`);
  console.log(`La oficina 3D sigue en ${ORIGIN}/?oficina`);
  if (!konsole.claudeBin) console.log('Aviso: no se encontró el CLI de claude; la Consola no podrá iniciar conversaciones.');
});
for (const sig of ['SIGINT', 'SIGTERM'] as const) process.on(sig, () => { konsole.shutdown(); sessions.shutdown(); engine?.shutdown(); team.stop(); v2.stop(); store.close(); process.exit(0); });
