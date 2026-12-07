// Conversations with the team (the chat sheet). Live mode talks to /api/console/* with the startup token and follows
// each thread over Server-Sent Events; mock mode simulates the conversations.
import type { CharState, ConsoleEvent, ConsoleThread } from '@office/core';
import { SKILLS, ORDER } from '@office/business-stratis/web';
import { Emitter, MODE, token } from '../lib/util.ts';

type Ev = Exclude<ConsoleEvent, { type: 'hello' }>;

class ConsoleStore extends Emitter {
  threads: ConsoleThread[] = [];
  /** char → latest thread id */
  byChar: Record<string, string> = {};
  /** selected character (the sheet shows its conversation) */
  current: string | null = null;
  /** thread id → events */
  events: Record<string, Ev[]> = {};
  /** thread id → { group index: option text } for multi-question answers */
  multi: Record<string, Record<number, string>> = {};
  /** start form instead of the conversation (new conversation, or an argument prefilled from the panel) */
  fresh: string | null = null;
  prefill: { char: string; arg: string } | null = null;
  lastError = '';
  private streamCtl: AbortController | null = null;
  private streamId: string | null = null;

  start(): void {
    if (MODE === 'mock') { setTimeout(() => { mockConv.seed(); this.refreshThreads(); }, 1500); setInterval(() => this.refreshThreads(), 1500); }
    else if (token) { this.refresh(); setInterval(() => this.refreshThreads(), 3000); }
  }

  // ---------------------------------------------------------------- transport
  private async api(method: string, route: string, body?: unknown): Promise<any> {
    const r = await fetch('api/console/' + route, { method, headers: { 'X-Office-Token': token || '', ...(body ? { 'Content-Type': 'application/json' } : {}) }, body: body ? JSON.stringify(body) : undefined, cache: 'no-store' });
    const j = await r.json().catch(() => ({}));
    if (!r.ok) throw new Error(j.error || 'Error ' + r.status);
    return j;
  }
  async openStream(id: string): Promise<void> {
    if (this.streamId === id) return;
    if (this.streamCtl) this.streamCtl.abort();
    this.streamId = id; this.events[id] = []; this.streamCtl = new AbortController();
    if (MODE === 'mock') { this.events[id] = mockConv.events(id); this.emit(); return; }
    try {
      const r = await fetch('api/console/stream?thread=' + encodeURIComponent(id), { headers: { 'X-Office-Token': token || '' }, signal: this.streamCtl.signal, cache: 'no-store' });
      if (!r.ok || !r.body) throw new Error('stream');
      const reader = r.body.getReader(); const dec = new TextDecoder(); let buf = '';
      for (;;) {
        const { value, done } = await reader.read(); if (done) break;
        buf += dec.decode(value, { stream: true });
        let k: number; let changed = false;
        while ((k = buf.indexOf('\n\n')) >= 0) {
          const chunk = buf.slice(0, k); buf = buf.slice(k + 2);
          const line = chunk.split('\n').find((l) => l.startsWith('data: ')); if (!line) continue;
          try {
            const ev = JSON.parse(line.slice(6)) as ConsoleEvent;
            if (ev.type === 'hello') { this.upsert(ev.thread); continue; }
            (this.events[id] = this.events[id] || []).push(ev);
            if (ev.type === 'status') this.patchStatus(id, ev.status, ev.note);
            changed = true;
          } catch { /* skip */ }
        }
        if (changed && this.streamId === id) this.emit();
      }
    } catch (e) { if ((e as Error).name !== 'AbortError') this.streamId = null; /* reconnect on next poll */ }
  }
  private upsert(t: ConsoleThread): void { const i = this.threads.findIndex((x) => x.id === t.id); if (i >= 0) this.threads[i] = t; else this.threads.unshift(t); this.index(); }
  private patchStatus(id: string, status: ConsoleThread['status'], note?: string | null): void {
    const t = this.threads.find((x) => x.id === id);
    if (t) { t.status = status; t.note = note ?? null; t.updated = new Date().toISOString(); t.running = status === 'thinking'; }
  }
  private index(): void {
    this.byChar = {};
    [...this.threads].sort((a, b) => a.updated.localeCompare(b.updated)).forEach((t) => { this.byChar[t.char] = t.id; });
  }
  async refreshThreads(): Promise<void> {
    if (MODE === 'mock') { this.threads = mockConv.list(); this.index(); this.emit(); return; }
    if (!token) return;
    try { const j = await this.api('GET', 'threads'); this.threads = j.threads; this.index(); this.lastError = ''; }
    catch (e) { this.lastError = (e as Error).message; }
    this.emit();
    const cur = this.current && this.byChar[this.current];
    if (cur && this.streamId !== cur) this.openStream(cur);
  }
  async refresh(): Promise<void> { await this.refreshThreads(); this.emit(); }

  // ---------------------------------------------------------------- actions
  async startThread(char: string, arg: string): Promise<void> {
    const sk = SKILLS[char]; this.lastError = ''; this.fresh = null; this.prefill = null;
    try {
      const t: ConsoleThread = MODE === 'mock' ? mockConv.start(char, arg) : (await this.api('POST', 'start', { skill: sk.skill, arg })).thread;
      this.upsert(t); this.streamId = null; await this.refresh(); this.openStream(t.id);
    } catch (e) { this.lastError = (e as Error).message; this.emit(); }
  }
  async reply(id: string, text: string): Promise<void> {
    this.lastError = '';
    try {
      if (MODE === 'mock') mockConv.reply(id, text); else await this.api('POST', 'reply', { thread: id, text });
      delete this.multi[id]; this.patchStatus(id, 'thinking');
      if (MODE === 'mock') this.events[id] = mockConv.events(id);
      this.emit();
    } catch (e) { this.lastError = (e as Error).message; this.emit(); }
  }
  async cancel(id: string): Promise<void> {
    try { if (MODE === 'mock') mockConv.cancel(id); else await this.api('POST', 'cancel', { thread: id }); } catch (e) { this.lastError = (e as Error).message; }
    this.refresh();
  }
  async close(id: string): Promise<void> {
    try { if (MODE === 'mock') mockConv.close(id); else await this.api('POST', 'close', { thread: id }); } catch (e) { this.lastError = (e as Error).message; }
    this.refresh();
  }
  /** Opens a character's latest conversation; with arg, the new-conversation form prefilled (never starts by itself). */
  select(char: string, arg?: string): void {
    if (!SKILLS[char]) return;
    this.current = char; this.fresh = null; this.lastError = ''; this.prefill = null;
    const t = this.threads.find((x) => x.id === this.byChar[char]);
    if (arg != null && !(t && t.status === 'thinking')) { this.prefill = { char, arg: String(arg) }; if (t) this.fresh = char; }
    if (this.byChar[char]) this.openStream(this.byChar[char]);
    this.emit();
  }
  openThread(char: string, id: string): void {
    this.current = char; this.byChar[char] = id; this.streamId = null; this.fresh = null; this.openStream(id); this.emit();
  }
  newConversation(): void { this.fresh = this.current; this.emit(); }
  pick(id: string, group: number, text: string): void { (this.multi[id] = this.multi[id] || {})[group] = text; this.emit(); }

  // ---------------------------------------------------------------- characters
  characterStates(): Record<string, { state: CharState; text: string }> {
    const out: Record<string, { state: CharState; text: string }> = {}; const now = Date.now();
    for (const char of ORDER) {
      const t = this.threads.find((x) => x.id === this.byChar[char]); if (!t) continue;
      const age = now - Date.parse(t.updated);
      if (t.status === 'thinking') out[char] = { state: 'working', text: 'pensando…' };
      else if (t.status === 'waiting') out[char] = { state: 'waiting', text: 'esperando tu respuesta' };
      // Celebrate briefly, then go back to idle activities (the bubble keeps the last outcome).
      else if (t.status === 'done' && age < 20000) out[char] = { state: 'success', text: 'listo' };
      else if (t.status === 'error' && age < 60000) out[char] = { state: 'failed', text: t.note || 'error' };
      else if (t.status === 'done' || t.status === 'error' || t.status === 'cancelled') {
        const mins = Math.max(0, Math.round(age / 60000));
        const label = t.status === 'done' ? 'listo' : t.status === 'error' ? 'falló' : 'cancelado';
        out[char] = { state: 'idle', text: `${label} · ${mins < 1 ? 'ahora' : 'hace ' + (mins < 60 ? mins + ' min' : Math.round(mins / 60) + ' h')}` };
      }
    }
    return out;
  }
  isRunnable = (id: string | null): boolean => !!id && !!SKILLS[id];

  /** Called by the mock conversations when something changes. */
  mockChanged(id: string): void { if (this.streamId === id) this.events[id] = mockConv.events(id); this.refreshThreads(); }
}

export const consoleStore = new ConsoleStore();

// ---------------------------------------------------------------- mock conversations
const mockConv = (() => {
  const list: ConsoleThread[] = []; const evs: Record<string, Ev[]> = {};
  const now = () => new Date().toISOString();
  const SCRIPTS: Record<string, { tools: [string, string][]; ask: string; done: string }> = {
    'stratis-sprint': {
      tools: [['Jira', 'atlassianUserInfo'], ['Jira', 'searchJiraIssuesUsingJql'], ['Leyendo', 'README.md']],
      ask: 'Encontré **3 tickets abiertos** asignados a ti en SED.\n\n**¿Cuál quieres trabajar?**\n1. SED-1834 — Ajustar filtros de candidatos (recomendado)\n2. SED-1836 — Error al guardar una vacante\n3. SED-1838 — Texto del footer en el portal\n\n**¿Leo también el Figma ligado al ticket?**\n1. Sí, léelo (recomendado)\n2. No, solo el ticket',
      done: 'Listo. Tomé **SED-1834** con su Figma y se lo pasé a `/stratis-spec` con el contenido precargado.\n\n- Disciplina: frontend\n- Repo probable: `ES-eStratis-FE-Backoffice-ReactJS`\n\nCuando quieras, sigue con el Spec writer.',
    },
    default: {
      tools: [['Leyendo', 'SKILL.md'], ['Buscando archivos', 'context/**'], ['Subagente', 'stratis-investigator']],
      ask: 'Revisé el contexto del workspace.\n\n**¿Sigo con el análisis completo?**\n1. Sí, continúa (recomendado)\n2. No, detente aquí',
      done: 'Terminé. Este es un ejemplo de respuesta final; en el tablero real verás el resultado de la skill.',
    },
  };
  const push = (id: string, ev: Ev) => { (evs[id] = evs[id] || []).push(ev); consoleStore.mockChanged(id); };
  const setStatus = (t: ConsoleThread, s: ConsoleThread['status']) => { t.status = s; t.updated = now(); t.running = s === 'thinking'; push(t.id, { type: 'status', status: s, note: null }); };
  function run(t: ConsoleThread, phase: 'ask' | 'done') {
    const sc = SCRIPTS[t.skill] || SCRIPTS.default;
    setStatus(t, 'thinking');
    if (phase === 'ask') {
      sc.tools.forEach(([label, target], i) => setTimeout(() => push(t.id, { type: 'tool', label, target }), 700 + i * 700));
      setTimeout(() => { push(t.id, { type: 'text', text: sc.ask }); push(t.id, { type: 'result', turns: 6, cost: 0.21, error: null }); setStatus(t, 'waiting'); }, 3200);
    } else {
      setTimeout(() => push(t.id, { type: 'tool', label: 'Skill', target: 'stratis-spec' }), 900);
      setTimeout(() => { push(t.id, { type: 'text', text: sc.done }); push(t.id, { type: 'result', turns: 4, cost: 0.12, error: null }); setStatus(t, 'done'); }, 2800);
    }
  }
  return {
    list: () => list.map((t) => ({ ...t })),
    events: (id: string) => evs[id] || [],
    start(char: string, arg: string): ConsoleThread {
      const skill = SKILLS[char].skill;
      const t: ConsoleThread = { id: Math.random().toString(16).slice(2, 10), skill, char, arg, status: 'thinking', created: now(), updated: now(), running: true, resumable: true, note: null, turns: 0, cost: 0 };
      list.unshift(t); evs[t.id] = [{ type: 'user', text: `/${skill}${arg ? ' ' + arg : ''}` }]; run(t, 'ask'); return { ...t };
    },
    reply(id: string, text: string) { const t = list.find((x) => x.id === id); if (!t) return; push(id, { type: 'user', text }); run(t, 'done'); },
    cancel(id: string) { const t = list.find((x) => x.id === id); if (t) setStatus(t, 'cancelled'); },
    close(id: string) { const t = list.find((x) => x.id === id); if (t) setStatus(t, 'done'); },
    seed() { return this.start('sprint', ''); },
  };
})();
