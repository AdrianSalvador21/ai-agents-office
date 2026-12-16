import { test } from 'node:test';
import assert from 'node:assert/strict';
import { shouldWait, usageFromLine } from './usage.ts';

// Shape captured from Claude Code 2.1.281 (F0).
const EVENT = {
  type: 'rate_limit_event',
  rate_limit_info: {
    status: 'allowed', resetsAt: 1797401400, rateLimitType: 'five_hour', overageStatus: 'rejected', isUsingOverage: false,
    unifiedWindows: { five_hour: { utilization: 0.09, resetsAt: 1797401400 }, seven_day: { utilization: 0.23, resetsAt: 1797458400 } },
  },
};

test('lee las dos ventanas del rate_limit_event', () => {
  const u = usageFromLine(EVENT, 'consola', new Date('2026-12-15T16:00:00Z'))!;
  assert.equal(u.status, 'allowed');
  assert.equal(u.fiveHour!.pct, 0.09);
  assert.equal(u.sevenDay!.pct, 0.23);
  assert.equal(u.fiveHour!.resetsAt, new Date(1797401400 * 1000).toISOString());
  assert.equal(u.source, 'consola');
});

test('ignora otras líneas y ventanas que no vienen', () => {
  assert.equal(usageFromLine({ type: 'result' }, 'x'), null);
  assert.equal(usageFromLine(null, 'x'), null);
  const u = usageFromLine({ type: 'rate_limit_event', rate_limit_info: { status: 'allowed', unifiedWindows: {} } }, 'x')!;
  assert.equal(u.fiveHour, null); assert.equal(u.sevenDay, null);
});

test('shouldWait: espera arriba del umbral o si Claude ya rechazó', () => {
  const base = usageFromLine(EVENT, 'x')!;
  assert.equal(shouldWait(base), null);
  assert.match(shouldWait({ ...base, fiveHour: { pct: 0.85, resetsAt: null } })!, /85%/);
  assert.match(shouldWait({ ...base, status: 'rejected' })!, /rechazó/);
  assert.equal(shouldWait(null), null);
});
