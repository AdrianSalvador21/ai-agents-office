// Mi día: GET /api/myday every 20 s (and when the view opens); every change goes through a token POST.
import type { DailySummary, MyDayState } from '@office/core';
import { Emitter, MODE, post } from '../lib/util.ts';

const POLL_MS = 20000;

class MyDayStore extends Emitter {
  st: MyDayState | null = null;
  error = '';
  dailies: DailySummary[] | null = null;
  private started = false;

  start(): void {
    if (this.started || MODE === 'mock') return;
    this.started = true;
    this.load(); setInterval(() => { this.load(); }, POLL_MS);
  }
  async load(): Promise<void> {
    if (MODE === 'mock') return;
    try {
      const r = await fetch('api/myday', { cache: 'no-store' });
      if (!r.ok) throw new Error('HTTP ' + r.status);
      this.st = await r.json(); this.error = '';
    } catch (e) { this.error = 'No se pudo leer Mi día: ' + (e as Error).message; }
    this.emit();
  }
  async loadDailies(): Promise<void> {
    try { const r = await fetch('api/myday/dailies', { cache: 'no-store' }); this.dailies = (await r.json()).dailies || []; } catch { this.dailies = []; }
    this.emit();
  }
  /** POST /api/myday/<route>, then reload. Returns null (and toasts) on error. */
  async act<T = any>(route: string, body: Record<string, unknown>, toast: (m: string) => void, okMsg?: string): Promise<T | null> {
    try {
      const r = await post<T>('api/myday/' + route, { date: this.st && this.st.date, ...body });
      if (okMsg) toast(okMsg);
      await this.load();
      return r;
    } catch (e) { toast((e as Error).message); return null; }
  }
  async setPaused(on: boolean): Promise<void> { await post('api/myday/pause', { date: this.st && this.st.date, on }); await this.load(); }
}

export const mydayStore = new MyDayStore();
