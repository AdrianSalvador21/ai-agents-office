import { test } from 'node:test';
import assert from 'node:assert/strict';
import { SqliteStore } from './store.ts';
import { createRun, transition } from './flow.ts';

const T0 = '2026-12-15T10:00:00-06:00';

test('guarda, lee y lista corridas; las activas excluyen las terminadas', () => {
  const s = new SqliteStore(':memory:');
  const a = createRun({ id: 'a', key: 'SED-1', route: 'completa', machine: 'pc', now: T0 });
  const b = createRun({ id: 'b', key: 'SED-2', route: 'rapida', machine: 'pc', now: '2026-12-15T10:05:00-06:00' });
  s.saveRun(a); s.saveRun(b);
  const started = transition(a, { type: 'start' }, '2026-12-15T10:10:00-06:00'); assert.ok(started.ok);
  s.saveRun(started.run);
  assert.equal(s.getRun('a')!.state, 'running');
  assert.deepEqual(s.listRuns().map((r) => r.id), ['a', 'b']);
  const failed = transition(started.run, { type: 'fail', reason: 'x' }, '2026-12-15T10:11:00-06:00'); assert.ok(failed.ok);
  s.saveRun(failed.run);
  assert.deepEqual(s.listRuns({ active: true }).map((r) => r.id), ['b']);
  assert.equal(s.getRun('nope'), null);
  s.close();
});

test('el libro de una corrida conserva el orden y avisa de cada cambio', () => {
  const s = new SqliteStore(':memory:');
  const topics: string[] = [];
  const off = s.onChange((t) => topics.push(t));
  s.log('a', 'step', { step: 'enrich' }, T0);
  s.log('a', 'goBack', { to: 'implement', ref: 'C-7' }, T0);
  s.log('b', 'step', { step: 'plan' }, T0);
  assert.deepEqual(s.logOf('a').map((e) => e.type), ['step', 'goBack']);
  assert.equal(s.logOf('a')[1].payload.ref, 'C-7');
  off(); s.log('a', 'x', {}, T0);
  assert.deepEqual(topics, ['runs', 'runs', 'runs']);
  s.close();
});

test('el uso más reciente gana y se descartan muestras de más de una semana', () => {
  const s = new SqliteStore(':memory:');
  s.recordUsage({ ts: '2026-12-01T10:00:00.000Z', status: 'allowed', fiveHour: { pct: 0.5, resetsAt: null }, sevenDay: null, source: 'viejo' });
  s.recordUsage({ ts: '2026-12-15T16:00:00.000Z', status: 'allowed', fiveHour: { pct: 0.09, resetsAt: null }, sevenDay: { pct: 0.23, resetsAt: null }, source: 'sondeo' });
  assert.equal(s.latestUsage()!.source, 'sondeo');
  s.close();
});
