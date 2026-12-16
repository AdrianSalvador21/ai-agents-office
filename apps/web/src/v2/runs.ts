// Runs on the page: start one, answer what it waits for, resume, cancel, push its branch, and the open run's detail
// (refreshed while it changes; the list itself comes with the v2 state stream).
import type { FlowConfig, Run, RunArtifacts, RunLogEntry, RouteId } from '@office/core';
import { Emitter, MODE, post, token } from '../lib/util.ts';

export const startRun = (key: string, route: RouteId | 'auto') => post<{ run: Run }>('api/v2/runs', { key, route }).then((r) => r.run);
export type Answer = { action: 'approve' | 'comment' | 'reply' | 'fix' | 'skip' | 'verify' | 'retry'; text?: string; ids?: string[]; results?: Record<string, 'pasa' | 'falla'> };
export const answerRun = (id: string, a: Answer) => post<{ run: Run }>(`api/v2/runs/${id}/answer`, a);
export const resumeRun = (id: string) => post(`api/v2/runs/${id}/resume`, {});
export const cancelRun = (id: string) => post(`api/v2/runs/${id}/cancel`, {});
export const pushRun = (id: string) => post<{ branch: string }>(`api/v2/runs/${id}/push`, {});
export const cleanupRun = (id: string) => post(`api/v2/runs/${id}/cleanup`, {});
export const saveFlows = (c: FlowConfig) => post<{ config: FlowConfig }>('api/v2/flows', c).then((r) => r.config);
export const tickAutomation = () => post<{ result: string }>('api/v2/automation/tick', {}).then((r) => r.result);
export async function loadFlows(): Promise<{ config: FlowConfig; lastTick: string | null }> {
  const r = await fetch('api/v2/flows', { cache: 'no-store' });
  if (!r.ok) throw new Error('No se pudo leer la configuración');
  return r.json();
}

class RunView extends Emitter {
  id: string | null = null;
  run: Run | null = null;
  log: RunLogEntry[] = [];
  artifacts: RunArtifacts | null = null;
  error = '';
  private timer: number | undefined;
  private stamp = '';

  open(id: string | null): void {
    if (id === this.id) return;
    window.clearInterval(this.timer);
    this.id = id; this.run = null; this.log = []; this.artifacts = null; this.error = ''; this.stamp = '';
    this.emit();
    if (!id) return;
    void this.load();
    this.timer = window.setInterval(() => void this.load(), 3000);
  }
  /** Reloads only when the run changed (the state stream carries updatedAt). */
  async load(force = false): Promise<void> {
    const id = this.id; if (!id) return;
    if (MODE === 'mock') { this.error = 'En modo ejemplo no hay corridas.'; this.emit(); return; }
    if (!token) { this.error = 'Para ver una corrida abre la URL con el token que imprimió el servidor.'; this.emit(); return; }
    try {
      const r = await fetch(`api/v2/runs/${id}`, { headers: { 'X-Office-Token': token }, cache: 'no-store' });
      const j = await r.json();
      if (!r.ok) { this.error = j.error || 'Error ' + r.status; this.emit(); return; }
      const stamp = j.run.updatedAt + ':' + j.log.length;
      if (!force && stamp === this.stamp) return;
      this.stamp = stamp; this.run = j.run; this.log = j.log; this.artifacts = j.artifacts; this.error = '';
      if (this.id === id) this.emit();
    } catch { /* next poll */ }
  }
}
export const runView = new RunView();
