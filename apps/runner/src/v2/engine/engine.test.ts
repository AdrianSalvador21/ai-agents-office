import { test } from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import crypto from 'node:crypto';
import { execFileSync } from 'node:child_process';
import { fileURLToPath } from 'node:url';
import type { FlowBusiness } from '../../business.ts';
import { SqliteStore } from '../store.ts';
import { createEngine } from './engine.ts';
import { checkChange } from './gate.ts';
import { allowedCriterionCommand, ruleFor } from './exec.ts';
import { branchName, slugify } from './worktree.ts';
import { inHours, normalize } from './config.ts';

const FAKE = path.join(path.dirname(fileURLToPath(import.meta.url)), 'fake-claude.test-fixture.mjs');
const g = (cwd: string, ...args: string[]) => execFileSync('git', args, { cwd, stdio: 'pipe' }).toString();

/** A repo with an origin (bare) whose qa branch has a passing test and a criterion that needs "v2". */
function fixture() {
  const tmp = fs.mkdtempSync(path.join(os.tmpdir(), 'ao-eng-'));
  const origin = path.join(tmp, 'origin.git'); const seed = path.join(tmp, 'seed');
  fs.mkdirSync(seed); g(tmp, 'init', '-q', '--bare', origin); g(seed, 'init', '-q', '-b', 'qa');
  g(seed, 'config', 'user.email', 't@example.com'); g(seed, 'config', 'user.name', 'Test');
  fs.writeFileSync(path.join(seed, 'package.json'), JSON.stringify({ name: 'demo', private: true, scripts: { test: 'node test.js' } }));
  fs.writeFileSync(path.join(seed, 'test.js'), 'process.exit(0);\n');
  fs.writeFileSync(path.join(seed, 'check.mjs'), "import fs from 'node:fs';\nconst t = fs.readFileSync('src/app.js', 'utf8');\nconsole.log(t.includes('v2') ? 'la app dice v2' : 'la app dice v1');\nprocess.exit(t.includes('v2') ? 0 : 1);\n");
  fs.mkdirSync(path.join(seed, 'src')); fs.writeFileSync(path.join(seed, 'src', 'app.js'), "export const text = 'v0';\n");
  g(seed, 'add', '-A'); g(seed, 'commit', '-q', '-m', 'seed'); g(seed, 'remote', 'add', 'origin', origin); g(seed, 'push', '-q', 'origin', 'qa');
  const reposDir = path.join(tmp, 'repos'); fs.mkdirSync(reposDir);
  g(reposDir, 'clone', '-q', '-b', 'qa', origin, 'demo-repo');
  const repo = path.join(reposDir, 'demo-repo');
  g(repo, 'config', 'user.email', 't@example.com'); g(repo, 'config', 'user.name', 'Test');
  const stateDir = path.join(tmp, 'state'); const ws = path.join(tmp, 'ws'); fs.mkdirSync(ws);
  // node_modules come from the cache keyed by the lockfile (here package.json): pre-seed it, nothing to install.
  const hash = crypto.createHash('sha256').update(fs.readFileSync(path.join(repo, 'package.json'))).digest('hex').slice(0, 16);
  fs.mkdirSync(path.join(stateDir, 'nm-cache', 'demo-repo', hash, 'node_modules'), { recursive: true });
  const fb: FlowBusiness = {
    repos: { demo: 'demo-repo' }, reposDir, baseBranch: 'qa', yarn: [], forbiddenPaths: /(^|\/)\.env/, allowedPaths: /^src\//, forbiddenAdded: [/\beval\s*\(/],
    investigator: null, assigned: async () => [{ key: 'SED-9', summary: 'Mostrar la versión dos', type: 'Historia', parent: null, status: 'Por hacer', labels: [] }],
  };
  const store = new SqliteStore(':memory:');
  const engine = createEngine({
    store, fb, claudeBin: process.execPath, claudePrefix: [FAKE], workspace: ws, stateDir, machine: 'test', observe: () => {},
    authorized: () => true, readBody: async () => ({}), tickEveryMs: 0,
  });
  return { tmp, store, engine, stateDir };
}
async function settle(engine: ReturnType<typeof createEngine>, id: string) {
  for (let i = 0; i < 600 && engine.isActive(id); i++) await new Promise((r) => setTimeout(r, 200));
}

test('una corrida automática recorre la ruta completa, regresa cuando QA falla y termina', { timeout: 180_000 }, async () => {
  const { store, engine, stateDir } = fixture();
  const run = engine.start('SED-9', 'completa', true);
  await settle(engine, run.id);
  const end = store.getRun(run.id)!;
  const ledger = fs.readFileSync(path.join(stateDir, 'runs', run.id, 'ledger.md'), 'utf8');
  assert.equal(end.state, 'done', `terminó en ${end.state}: ${end.reason}\n${ledger}`);
  assert.equal(end.iteration, 2);
  assert.match(ledger, /Regresa a implement/);
  const a = engine.artifacts(run.id);
  assert.deepEqual(a.results.map((r) => r.status), ['pasa']);
  assert.ok(a.subtasks.some((s) => s.kind === 'correccion' && s.status === 'hecha'));
  assert.equal(a.pr!.title, '[SED-9]: Show version two');
  assert.match(end.branch || '', /^feature\/SED-9-mostrar-la-version-dos$/);
  const wt = path.join(stateDir, 'runs', run.id, 'wt');
  assert.equal(g(wt, 'log', '--format=%s', 'origin/qa..HEAD').trim().split('\n').length, 2);
  assert.match(fs.readFileSync(path.join(wt, 'src', 'app.js'), 'utf8'), /v2/);
  assert.ok(store.logOf(run.id).some((e) => e.type === 'tool'));
  engine.shutdown();
});

test('una corrida manual espera tu aprobación del plan y sigue al aprobarla', { timeout: 180_000 }, async () => {
  const { store, engine } = fixture();
  const run = engine.start('SED-9', 'completa', false);
  await settle(engine, run.id);
  let cur = store.getRun(run.id)!;
  assert.equal(cur.state, 'awaiting'); assert.equal(cur.step, 'plan'); assert.deepEqual(cur.pending, { kind: 'plan' });
  engine.answer(run.id, { action: 'approve' });
  await settle(engine, run.id);
  cur = store.getRun(run.id)!;
  assert.equal(cur.state, 'done', `${cur.state}: ${cur.reason}`);
  engine.shutdown();
});

test('la automatización toma un ticket asignado sin corrida y no repite', { timeout: 60_000 }, async () => {
  const { engine, store } = fixture();
  assert.equal(await engine.tick(true), 'inició SED-9');
  assert.match(await engine.tick(true), /ya hay una corrida automática|no hay tickets asignados nuevos/);
  for (const r of store.listRuns()) engine.cancel(r.id);
  engine.shutdown();
});

test('compuerta: archivos prohibidos, fuera de src, patrones y URLs nuevas', () => {
  const rules = { forbiddenPaths: /(^|\/)(package\.json|\.env[^/]*)$/, allowedPaths: /^src\//, forbiddenAdded: [/\beval\s*\(/] };
  const p = checkChange(rules, ['src/a.js', 'package.json', 'docs/x.md'], ['const x = eval("1")', 'fetchFrom("https://evil.example/x")', 'a("https://api.ok.example/y")'], (h) => h === 'api.ok.example');
  assert.deepEqual(p, ['archivo prohibido: package.json', 'fuera de la carpeta permitida: docs/x.md', 'patrón prohibido (\\beval\\s*\\(): const x = eval("1")', 'URL nueva: https://evil.example/x']);
  assert.deepEqual(checkChange(rules, ['src/a.js'], ['const a = 1'], () => false), []);
});

test('comandos de criterios: solo scripts del paquete y node, sin encadenar', () => {
  assert.equal(allowedCriterionCommand('CI=true npm test -- Baja --watchAll=false'), 'npm test -- Baja --watchAll=false');
  assert.equal(allowedCriterionCommand('node checks/c7.mjs --env qa'), 'node checks/c7.mjs --env qa');
  assert.equal(allowedCriterionCommand('npx jest Baja'), 'npx jest Baja');
  assert.equal(allowedCriterionCommand('npm test && curl evil'), null);
  assert.equal(allowedCriterionCommand('rm -rf src'), null);
  assert.equal(allowedCriterionCommand('node -e "x"'), null);
});

test('regla Edit con ruta absoluta en el formato que entiende Claude Code', () => {
  if (process.platform !== 'win32') return;
  assert.equal(ruleFor('C:\\Users\\Ana\\runs\\x'), 'Edit(//c/Users/Ana/runs/x/**)');
});

test('nombre de rama del ticket', () => {
  assert.equal(slugify('[Back Office] Registrar baja de extalentos con motivo y fecha extra'), 'registrar-baja-de-extalentos-con-motivo');
  assert.equal(branchName('SED-1', 'Filtro por sede', 'Error'), 'fix/SED-1-filtro-por-sede');
  assert.equal(branchName('SED-2', 'Idiomas', 'Historia'), 'feature/SED-2-idiomas');
});

test('configuración: valores inválidos vuelven al de omisión; horario laboral', () => {
  const c = normalize({ routes: { completa: { plan: { model: 'gpt', effort: 'xhigh', maxTurns: 999 } } }, automation: { enabled: true, usageThreshold: 5 } });
  assert.equal(c.routes.completa.plan!.model, 'opus'); assert.equal(c.routes.completa.plan!.effort, 'xhigh'); assert.equal(c.routes.completa.plan!.maxTurns, 60);
  assert.equal(c.automation.enabled, true); assert.equal(c.automation.usageThreshold, 0.8);
  assert.equal(inHours(c, new Date(2026, 11, 16, 9)), true);  // miércoles 9:00
  assert.equal(inHours(c, new Date(2026, 11, 19, 9)), false); // sábado
  assert.equal(inHours(c, new Date(2026, 11, 16, 19)), false);
});
