// /api/summary: polled every 15 s. If the runner does not answer on the first try (or with ?mock=1), the
// example simulator takes over and also drives the characters.
import type { Summary } from '@office/core';
import { Emitter, MODE } from '../lib/util.ts';
import * as mock from '../mock/mock.ts';

const POLL_MS = 15000;

export type SimStates = Record<string, { state?: string; text?: string; inSession?: boolean }>;

class SummaryStore extends Emitter {
  data: Summary | null = null;
  stale = false;
  /** Character states from the mock simulator (live mode derives them from data). */
  simStates: SimStates | null = null;
  started = false;

  start(): void {
    if (this.started) return;
    this.started = true;
    if (MODE === 'mock') { this.startMock(); return; }
    this.poll().then((ok) => {
      if (!ok) { this.startMock(); return; }
      setInterval(() => { this.poll(); }, POLL_MS);
    });
  }
  private startMock(): void {
    mock.simulator((d, states) => { this.data = d; this.simStates = states as SimStates; this.emit(); });
  }
  async poll(): Promise<boolean> {
    try {
      const r = await fetch('api/summary', { cache: 'no-store' });
      if (!r.ok) throw new Error('HTTP ' + r.status);
      this.data = await r.json(); this.stale = false; this.emit();
      return true;
    } catch {
      this.stale = true;
      if (this.data) { this.emit(); return true; }
      return false;
    }
  }
  isMock(): boolean { return MODE === 'mock' || (!!this.data && this.data.source === 'mock'); }
  setAutomationLocal(automation: Summary['automation']): void { if (this.data) { this.data = { ...this.data, automation }; this.emit(); } }
}

export const summaryStore = new SummaryStore();
export { mock };
