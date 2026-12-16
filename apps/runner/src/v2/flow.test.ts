import { test } from 'node:test';
import assert from 'node:assert/strict';
import type { Run, RunEvent } from '@office/core';
import { createRun, failureSignature, isStale, MAX_ITERATIONS, STALE_AFTER_MS, transition } from './flow.ts';

const T0 = '2026-12-15T10:00:00-06:00';
const fresh = (route: 'completa' | 'rapida' = 'completa') => createRun({ id: 'r1', key: 'SED-1664', route, machine: 'adrian-pc', now: T0 });

function apply(run: Run, ...evs: RunEvent[]): Run {
  for (const ev of evs) {
    const t = transition(run, ev, T0);
    assert.ok(t.ok, `transición rechazada: ${ev.type} (${!t.ok ? t.error : ''})`);
    run = t.run;
  }
  return run;
}
const at = (step: string) => (r: Run) => { assert.equal(r.step, step); return r; };
const failC7 = (detail = 'esperado 0 · obtenido 1') =>
  ({ type: 'goBack', to: 'implement', reason: { kind: 'criterion', ref: 'C-7', detail } }) as const;

test('una corrida recorre su ruta completa en orden y termina', () => {
  let r = apply(fresh(), { type: 'start' });
  assert.equal(r.state, 'running'); assert.equal(r.iteration, 1); at('enrich')(r);
  for (const s of ['plan', 'implement', 'integrador', 'code-review', 'qa', 'release']) { r = apply(r, { type: 'stepDone' }); at(s)(r); }
  r = apply(r, { type: 'stepDone' });
  assert.equal(r.state, 'done'); assert.equal(r.step, null);
});

test('la ruta rápida usa el crítico en lugar del plan y no tiene qa', () => {
  const r = fresh('rapida');
  assert.deepEqual(r.steps, ['enrich', 'critico', 'implement', 'integrador', 'code-review', 'release']);
});

test('un criterio que falla en qa regresa a implement y abre la siguiente vuelta', () => {
  let r = apply(fresh(), { type: 'start' }, { type: 'stepDone' }, { type: 'stepDone' }, { type: 'stepDone' }, { type: 'stepDone' }, { type: 'stepDone' });
  at('qa')(r);
  r = apply(r, failC7());
  assert.equal(r.state, 'running'); at('implement')(r); assert.equal(r.iteration, 2);
  assert.ok(r.lastFailures['C-7']);
});

test('el mismo criterio fallando dos veces igual detiene el bucle y espera a una persona', () => {
  let r = apply(fresh(), { type: 'start' }, { type: 'stepDone' }, { type: 'stepDone' }, { type: 'stepDone' }, { type: 'stepDone' }, { type: 'stepDone' });
  r = apply(r, failC7('esperado 0 · obtenido 1 · 120 ms'));
  r = apply(r, { type: 'stepDone' }, { type: 'stepDone' }, { type: 'stepDone' });
  at('qa')(r);
  at('qa')(r);
  r = apply(r, failC7('esperado 0 · obtenido 1 · 98 ms')); // misma falla, otro tiempo
  assert.equal(r.state, 'awaiting'); assert.match(r.reason || '', /dos veces/); at('qa')(r);
});

test('una falla distinta del mismo criterio sí permite otra vuelta', () => {
  let r = apply(fresh(), { type: 'start' }, { type: 'stepDone' }, { type: 'stepDone' }, { type: 'stepDone' }, { type: 'stepDone' }, { type: 'stepDone' });
  r = apply(r, failC7('obtenido 3'));
  r = apply(r, { type: 'stepDone' }, { type: 'stepDone' }, { type: 'stepDone' });
  at('qa')(r);
  r = apply(r, failC7('timeout de la API'));
  assert.equal(r.state, 'running'); assert.equal(r.iteration, 3);
});

test(`después de ${MAX_ITERATIONS} vueltas se detiene y pregunta`, () => {
  let r = apply(fresh(), { type: 'start' }, { type: 'stepDone' }, { type: 'stepDone' });
  at('implement')(r);
  const back = (ref: string) => ({ type: 'goBack', to: 'implement', reason: { kind: 'integrator', ref, detail: ref } }) as const;
  r = apply(r, { type: 'stepDone' }, back('lint'));      // vuelta 2
  r = apply(r, { type: 'stepDone' }, back('test'));      // vuelta 3
  r = apply(r, { type: 'stepDone' }, back('build'));     // ya no hay vuelta 4
  assert.equal(r.state, 'awaiting'); assert.equal(r.iteration, MAX_ITERATIONS); assert.match(r.reason || '', /vueltas/);
});

test('no se puede regresar a un paso posterior ni a uno fuera de la ruta', () => {
  const r = apply(fresh('rapida'), { type: 'start' }, { type: 'stepDone' });
  at('critico')(r);
  assert.equal(transition(r, { type: 'goBack', to: 'release', reason: { kind: 'qa', ref: 'x', detail: '' } }, T0).ok, false);
  assert.equal(transition(r, { type: 'goBack', to: 'qa', reason: { kind: 'qa', ref: 'x', detail: '' } }, T0).ok, false);
});

test('esperar una decisión, pausar por límite, perder señal y reanudar', () => {
  let r = apply(fresh(), { type: 'start' }, { type: 'needInput', reason: '¿Qué escala de nivel usamos?' });
  assert.equal(r.state, 'awaiting');
  r = apply(r, { type: 'answer' }, { type: 'limit', reason: 'ventana de 5 h al 82%' });
  assert.equal(r.state, 'paused');
  r = apply(r, { type: 'resume' }, { type: 'lost' });
  assert.equal(r.state, 'stale');
  r = apply(r, { type: 'resume' });
  assert.equal(r.state, 'running'); at('enrich')(r);
});

test('una corrida terminada no acepta más eventos', () => {
  const r = apply(fresh(), { type: 'start' }, { type: 'fail', reason: 'claude no inició' });
  assert.equal(transition(r, { type: 'resume' }, T0).ok, false);
  assert.equal(transition(r, { type: 'cancel' }, T0).ok, false);
});

test('isStale detecta una corrida sin latido', () => {
  const r = apply(fresh(), { type: 'start' });
  assert.equal(isStale(r, Date.parse(T0) + STALE_AFTER_MS - 1), false);
  assert.equal(isStale(r, Date.parse(T0) + STALE_AFTER_MS + 1), true);
});

test('failureSignature ignora rutas, horas y duraciones', () => {
  assert.equal(failureSignature('Falló C:\\repo\\a.js a las 10:22 en 120 ms'), failureSignature('falló C:\\otro\\b.js a las 11:05 en 98 ms'));
  assert.notEqual(failureSignature('esperado 0 obtenido 1'), failureSignature('esperado 0 obtenido 3'));
});
