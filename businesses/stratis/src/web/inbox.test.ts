import { test } from 'node:test';
import assert from 'node:assert/strict';
import type { ConsoleThread, Run, Spec, Summary, Ticket, V2State } from '@office/core';
import { boardColumns, inboxItems } from './inbox.ts';

const ticket = (key: string, phase: Ticket['phase'], extra: Partial<Ticket> = {}): Ticket =>
  ({ key, stages: [], ts: '2026-12-15T10:00:00-06:00', pipeline: 'jira', phase, scope: 'actual', summary: 'Resumen ' + key, ...extra });
const spec = (key: string, status: string): Spec => ({
  key, discipline: 'frontend', folder: key, path: '', title: 'Plan ' + key, status, statusRaw: status, date: null, objective: null, expected: null,
  mtime: '2026-12-15T09:00:00-06:00', subtask: false, jira: key, branch: null, criteria: null, validation: null, parentKey: null,
  progress: '', pct: 0, next: null, group: '', jiraStatus: null, scope: 'actual',
});
const summary = (tickets: Ticket[], specs: Spec[] = []): Summary => ({ tickets, specs, active: [] } as unknown as Summary);
const thread = (status: ConsoleThread['status']): ConsoleThread =>
  ({ id: 't1', skill: 'stratis-spec', char: 'specwriter', arg: 'SED-1540', status, created: '', updated: '2026-12-15T11:00:00-06:00', note: null, turns: 1, cost: 0, running: false, resumable: true });
const run = (state: Run['state'], key = 'SED-9'): Run => ({
  id: 'r-' + key, key, parentKey: null, route: 'completa', steps: [], state, step: 'qa', iteration: 2, machine: 'adrian-pc', reason: 'C-7 falló dos veces',
  lastFailures: {}, automatic: true, pending: null, routeChoice: 'completa', branch: null, repo: null, title: key, createdAt: '', updatedAt: '2026-12-15T11:30:00-06:00', heartbeatAt: null,
});
const v2 = (runs: Run[], pct = 0.1): V2State => ({ sessions: [], team: null,
  generatedAt: '', machine: { name: 'pc', claudeVersion: null, auth: 'plan', maxConcurrent: 3 }, runs,
  usage: { ts: '2026-12-15T11:00:00Z', status: 'allowed', fiveHour: { pct, resetsAt: null }, sevenDay: { pct: 0.2, resetsAt: null }, source: 'x' },
});

test('la bandeja junta lo que te toca: fallas primero, luego acciones', () => {
  const data = summary([ticket('SED-1', 'resuelto'), ticket('SED-2', 'fallido', { stage: 'implementación falló' }), ticket('SED-3', 'triado')]);
  const items = inboxItems(data, [], null);
  assert.deepEqual(items.map((i) => i.key), ['SED-2', 'SED-1']); // SED-3 espera a otra persona
  assert.equal(items[0].tone, 'fail');
  assert.equal(items[1].kind, 'plan');
});

test('una conversación esperando respuesta y las corridas v2 entran a la bandeja', () => {
  const items = inboxItems(summary([]), [thread('waiting'), { ...thread('done'), id: 't2' }], v2([run('awaiting'), run('running', 'SED-10'), run('stale', 'SED-11')]));
  assert.deepEqual(items.map((i) => i.kind), ['decision', 'pregunta', 'sin-senal']);
  assert.equal(items[0].title, 'C-7 falló dos veces');
  assert.match(items[0].meta, /vuelta 2/);
});

test('una corrida v2 del mismo ticket reemplaza al aviso derivado de los logs', () => {
  const items = inboxItems(summary([ticket('SED-9', 'resuelto')]), [], v2([run('awaiting')]));
  assert.equal(items.filter((i) => i.key === 'SED-9').length, 1);
  assert.equal(items[0].id, 'r:r-SED-9');
});

test('avisa cuando la ventana de 5 h pasa del umbral', () => {
  assert.equal(inboxItems(summary([]), [], v2([], 0.5)).length, 0);
  const it = inboxItems(summary([]), [], v2([], 0.86));
  assert.equal(it.length, 1); assert.match(it[0].title, /86%/);
});

test('el tablero acomoda cada ticket en su fase y filtra fuera del sprint', () => {
  const data = summary(
    [ticket('SED-1', 'nuevo'), ticket('SED-2', 'pr', { branch: 'fix/x' }), ticket('SED-3', 'triado', { scope: 'fuera' }), ticket('SED-4', 'sinfront')],
    [spec('SED-5', 'Draft')],
  );
  const cols = boardColumns(data);
  const where = (k: string) => cols.find((c) => c.cards.some((x) => x.key === k))?.id;
  assert.equal(where('SED-1'), 'investigar');
  assert.equal(where('SED-5'), 'plan');
  assert.equal(where('SED-2'), 'verificacion');
  assert.equal(where('SED-3'), undefined); // fuera del sprint
  assert.equal(where('SED-4'), undefined); // sin frontend
  assert.equal(boardColumns(data, { scope: 'todo' }).some((c) => c.cards.some((x) => x.key === 'SED-3')), true);
  assert.equal(boardColumns(data, { query: 'sed-5' }).flatMap((c) => c.cards).length, 1);
});

test('los textos hablan de pasos, no de los personajes de la oficina', async () => {
  const { plain } = await import('./inbox.ts');
  assert.equal(plain('Nora dejó dudas a quien lo reportó'), 'El triage dejó dudas a quien lo reportó');
  assert.equal(plain('Seguir con Leo'), 'Seguir');
  assert.equal(plain('Leo (o Bruno, si es chico) lo programa.'), 'El implementador lo programa.');
  const items = inboxItems(summary([ticket('SED-1', 'resuelto')]), [], null);
  assert.equal(items[0].title, 'Resumen SED-1');
  assert.match(items[0].meta, /^SED-1 · /);
});
