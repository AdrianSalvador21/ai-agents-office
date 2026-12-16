// Sessions on the page: start, reply, cancel and close (token-protected POSTs), the open session followed over a
// fetch-based SSE stream (it needs the token header, which EventSource cannot send) and the searchable list.
import type { SessionInfo, SessionMessage, SessionMode } from '@office/core';
import { Emitter, MODE, post, token } from '../lib/util.ts';

export type ModelChoice = 'auto' | 'haiku' | 'sonnet' | 'opus';

export async function startSession(mode: SessionMode, text: string, model: ModelChoice): Promise<SessionInfo> {
  const r = await post<{ session: SessionInfo }>('api/v2/sessions', { mode, text, ...(model !== 'auto' ? { model } : {}) });
  return r.session;
}
export const replySession = (id: string, text: string) => post<{ session: SessionInfo }>(`api/v2/sessions/${id}/reply`, { text });
export const cancelSession = (id: string) => post(`api/v2/sessions/${id}/cancel`, {});
export const closeSession = (id: string) => post(`api/v2/sessions/${id}/close`, {});

class SessionView extends Emitter {
  id: string | null = null;
  session: SessionInfo | null = null;
  messages: SessionMessage[] = [];
  error = '';
  private ctl: AbortController | null = null;

  open(id: string | null): void {
    if (id === this.id) return;
    this.ctl?.abort(); this.ctl = null;
    this.id = id; this.session = null; this.messages = []; this.error = '';
    this.emit();
    if (id) void this.follow(id);
  }

  private async follow(id: string): Promise<void> {
    if (MODE === 'mock') { this.error = 'En modo ejemplo no hay sesiones.'; this.emit(); return; }
    if (!token) { this.error = 'Para leer las sesiones abre la URL con el token que imprimió el servidor.'; this.emit(); return; }
    let after = 0;
    // Reconnects after a dropped stream, asking only for what it has not seen.
    for (let attempt = 0; this.id === id && attempt < 50; attempt++) {
      const ctl = new AbortController(); this.ctl = ctl;
      try {
        const r = await fetch(`api/v2/sessions/${id}/stream?after=${after}`, { headers: { 'X-Office-Token': token }, signal: ctl.signal, cache: 'no-store' });
        if (!r.ok) { const j = await r.json().catch(() => ({})); this.error = (j as { error?: string }).error || 'Error ' + r.status; this.emit(); return; }
        const reader = r.body!.getReader(); const dec = new TextDecoder(); let buf = '';
        for (;;) {
          const { value, done } = await reader.read();
          if (done) break;
          buf += dec.decode(value, { stream: true });
          let i;
          while ((i = buf.indexOf('\n\n')) >= 0) {
            const frame = buf.slice(0, i); buf = buf.slice(i + 2);
            const ev = /^event: (\w+)/m.exec(frame)?.[1]; const data = /^data: (.*)$/m.exec(frame)?.[1];
            if (!ev || !data || this.id !== id) continue;
            if (ev === 'session') this.session = JSON.parse(data);
            if (ev === 'message') { const m: SessionMessage = JSON.parse(data); if (m.id > after) { after = m.id; this.messages.push(m); } }
            this.emit();
          }
        }
      } catch { if (ctl.signal.aborted) return; }
      await new Promise((res) => setTimeout(res, 1500));
    }
  }
}
export const sessionView = new SessionView();

/** The full list (search and source filter), fetched on demand; the state stream only carries the latest 60. */
class SessionList extends Emitter {
  items: SessionInfo[] | null = null;
  async load(q: string, sources: string): Promise<void> {
    try {
      const r = await fetch(`api/v2/sessions?source=${encodeURIComponent(sources)}&q=${encodeURIComponent(q)}`, { cache: 'no-store' });
      this.items = r.ok ? (await r.json()).sessions : [];
    } catch { this.items = []; }
    this.emit();
  }
}
export const sessionList = new SessionList();
