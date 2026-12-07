// Sprint scope: the server tags each ticket/spec (actual | anterior | fix | fuera). Without sprint data, everything shows.
import type { Scope, Summary } from '@office/core';
import type { ScopeMode } from './context.tsx';

export const sprintOn = (d: Summary | null): boolean => !!(d && d.sprint && d.sprint.state === 'ok');
export function inScope(d: Summary | null, mode: ScopeMode, x: { scope: Scope }): boolean {
  if (!sprintOn(d) || mode === 'todo') return true;
  return mode === 'actual' ? x.scope === 'actual' : x.scope === 'actual' || x.scope === 'anterior' || x.scope === 'fix';
}
