// The run state machine, pure: (run, event, now) -> next run. No I/O; the engine persists what this returns.
// A run walks its route's steps in order; a go-back (failed criterion, review finding, QA, integrator) returns to an
// earlier step and starts the next lap, within the limits below.
import type { BackReason, RouteId, Run, RunEvent, StepId } from '@office/core';
import { ROUTES } from '@office/core';

/** Full laps per run before it stops and asks. */
export const MAX_ITERATIONS = 3;
/** A running run without a heartbeat for this long is considered stale (machine asleep or gone). */
export const STALE_AFTER_MS = 2 * 60_000;

export interface NewRun {
  id: string; key: string; route: RouteId; machine: string; now: string;
  parentKey?: string | null; automatic?: boolean; routeChoice?: RouteId | 'auto'; title?: string;
}

export function createRun(o: NewRun): Run {
  return {
    id: o.id, key: o.key, parentKey: o.parentKey ?? null, route: o.route, steps: [...ROUTES[o.route]],
    state: 'queued', step: null, iteration: 0, machine: o.machine, reason: null, lastFailures: {},
    automatic: !!o.automatic, pending: null, routeChoice: o.routeChoice ?? o.route, branch: null, repo: null, title: o.title ?? o.key,
    createdAt: o.now, updatedAt: o.now, heartbeatAt: null,
  };
}

export type Transition = { ok: true; run: Run } | { ok: false; run: Run; error: string };

const FINAL = new Set(['done', 'failed', 'cancelled']);

/** Normalizes a failure output so the same failure is recognized across laps (numbers, times and paths vary). */
export function failureSignature(text: string): string {
  return String(text || '')
    .toLowerCase()
    .replace(/[a-z]:\\[^\s'"]*/g, '<path>')
    .replace(/\/[\w./-]+/g, '<path>')
    .replace(/\d+(\.\d+)?\s*(ms|s|seg|min)\b/g, '<t>')
    .replace(/\b\d{2}:\d{2}(:\d{2})?\b/g, '<t>')
    .replace(/\s+/g, ' ')
    .trim()
    .slice(0, 300);
}

export function transition(run: Run, ev: RunEvent, now: string): Transition {
  const bad = (error: string): Transition => ({ ok: false, run, error });
  const next = (patch: Partial<Run>): Transition => ({ ok: true, run: { ...run, ...patch, updatedAt: now } });
  if (FINAL.has(run.state) && ev.type !== 'cancel') return bad(`la corrida ya terminó (${run.state})`);

  switch (ev.type) {
    case 'start':
      if (run.state !== 'queued') return bad('solo una corrida en cola puede arrancar');
      return next({ state: 'running', step: run.steps[0], iteration: 1, reason: null, pending: null, heartbeatAt: now });

    case 'stepDone': {
      if (run.state !== 'running' || !run.step) return bad('no hay un paso corriendo');
      const i = run.steps.indexOf(run.step);
      if (i === run.steps.length - 1) return next({ state: 'done', step: null, reason: null });
      return next({ step: run.steps[i + 1], reason: null });
    }

    case 'goBack': {
      if (run.state !== 'running' || !run.step) return bad('no hay un paso corriendo');
      const from = run.steps.indexOf(run.step);
      const to = run.steps.indexOf(ev.to);
      if (to < 0) return bad(`el paso ${ev.to} no está en la ruta ${run.route}`);
      if (to >= from) return bad('solo se puede regresar a un paso anterior');
      return goBack(run, ev.to, ev.reason, now);
    }

    case 'needInput':
      if (run.state !== 'running') return bad('solo una corrida que está corriendo puede pedir una decisión');
      return next({ state: 'awaiting', reason: ev.reason, pending: ev.pending ?? null });

    case 'answer':
      if (run.state !== 'awaiting') return bad('la corrida no espera una decisión');
      return next({ state: 'running', reason: null, pending: null, heartbeatAt: now });

    case 'limit':
      if (run.state !== 'running' && run.state !== 'queued') return bad('solo una corrida activa se puede pausar');
      return next({ state: 'paused', reason: ev.reason });

    case 'lost':
      if (run.state !== 'running') return bad('solo una corrida que está corriendo puede perder la señal');
      return next({ state: 'stale', reason: 'la máquina dejó de responder' });

    case 'resume':
      if (run.state !== 'paused' && run.state !== 'stale') return bad('solo una corrida pausada o sin señal se puede reanudar');
      return next({ state: run.step ? 'running' : 'queued', reason: null, heartbeatAt: now });

    case 'fail':
      if (run.state !== 'running') return bad('solo una corrida que está corriendo puede fallar');
      return next({ state: 'failed', reason: ev.reason });

    case 'cancel':
      if (FINAL.has(run.state)) return bad(`la corrida ya terminó (${run.state})`);
      return next({ state: 'cancelled', reason: 'cancelada' });
  }
}

function goBack(run: Run, to: StepId, reason: BackReason, now: string): Transition {
  const sig = failureSignature(reason.signature ?? reason.detail);
  const prev = run.lastFailures[reason.ref];
  const lastFailures = { ...run.lastFailures, [reason.ref]: sig };
  const stop = (why: string): Transition =>
    ({ ok: true, run: { ...run, lastFailures, state: 'awaiting', reason: why, pending: { kind: 'stop', why }, updatedAt: now } });
  if (prev !== undefined && prev === sig) {
    return stop(`${reason.ref} falló dos veces seguidas igual; el agente no sabe arreglarlo`);
  }
  if (run.iteration >= MAX_ITERATIONS) {
    return stop(`se agotaron las ${MAX_ITERATIONS} vueltas (último motivo: ${reason.ref})`);
  }
  return { ok: true, run: { ...run, lastFailures, state: 'running', step: to, iteration: run.iteration + 1, reason: null, updatedAt: now } };
}

/** Records a heartbeat from the machine running the step. */
export const heartbeat = (run: Run, now: string): Run => ({ ...run, heartbeatAt: now });

/** True when a running run has gone quiet for longer than STALE_AFTER_MS. */
export function isStale(run: Run, nowMs: number): boolean {
  if (run.state !== 'running') return false;
  const last = Date.parse(run.heartbeatAt || run.updatedAt);
  return Number.isFinite(last) && nowMs - last > STALE_AFTER_MS;
}
