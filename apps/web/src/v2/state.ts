// v2 client state: /api/v2/state over Server-Sent Events (reconnects on its own), the usage probe and a toast.
// /api/summary and the console threads keep coming from the stores the office already uses.
import type { UsageSnapshot, V2State } from '@office/core';
import { Emitter, MODE, post } from '../lib/util.ts';

class V2Store extends Emitter {
  data: V2State | null = null;
  connected = false;
  probing = false;
  private es: EventSource | null = null;

  start(): void {
    if (MODE === 'mock' || this.es) return;
    const es = new EventSource('api/v2/stream');
    this.es = es;
    es.addEventListener('state', (ev) => {
      try { this.data = JSON.parse((ev as MessageEvent).data); this.connected = true; this.emit(); } catch { /* malformed frame */ }
    });
    es.onerror = () => { if (this.connected) { this.connected = false; this.emit(); } };
  }

  /** Asks Claude for a fresh usage reading (a tiny haiku run). Needs the console token. */
  async probe(): Promise<UsageSnapshot | null> {
    this.probing = true; this.emit();
    try {
      const r = await post<{ usage: UsageSnapshot | null }>('api/v2/usage/probe', {});
      return r.usage;
    } finally { this.probing = false; this.emit(); }
  }
}
export const v2Store = new V2Store();

class Toast extends Emitter {
  msg = '';
  private timer: number | undefined;
  show(m: string): void {
    this.msg = m; this.emit();
    window.clearTimeout(this.timer);
    this.timer = window.setTimeout(() => { this.msg = ''; this.emit(); }, 2800);
  }
}
export const toast = new Toast();
