// The v2 frame: side navigation, this machine and the plan usage at the foot, the current page and the toast.
import type { ReactNode } from 'react';
import type { WorkAction } from '@office/business-stratis/web';
import { inboxItems } from '@office/business-stratis/web';
import { useStore } from '../app/context.tsx';
import { summaryStore } from '../state/summary.ts';
import { consoleStore } from '../state/console.ts';
import { copyText } from '../lib/util.ts';
import { href, useRoute, type Page } from './router.ts';
import { toast, v2Store } from './state.ts';
import { startSession } from './sessions.ts';
import { startRun } from './runs.ts';

const NAV: { page: Page; label: string; soon?: string }[] = [
  { page: 'inicio', label: 'Te necesita' },
  { page: 'sesiones', label: 'Sesiones' },
  { page: 'corridas', label: 'Corridas' },
  { page: 'tablero', label: 'Tablero' },
  { page: 'flujos', label: 'Flujos' },
  { page: 'midia', label: 'Mi día' },
  { page: 'uso', label: 'Uso y equipo' },
];

const pct = (n: number | undefined | null) => (n == null ? '—' : Math.round(n * 100) + '%');

/** The inbox, shared by the nav badge and the start page. */
export function useInbox() {
  useStore(summaryStore); useStore(consoleStore); useStore(v2Store);
  return inboxItems(summaryStore.data, consoleStore.threads, v2Store.data);
}

/** What a work action does in v2 (F1): copy the PR text, or go where the work happens today. */
export async function runAction(a: WorkAction): Promise<void> {
  if (a.act === 'pr') {
    try {
      const r = await fetch('api/pr?key=' + encodeURIComponent(a.arg), { cache: 'no-store' });
      if (!r.ok) throw new Error();
      const pr = await r.json();
      await copyText(`${pr.title}\n\n${pr.description}`, (m) => toast.show(m === 'Copiado' ? 'Texto del PR copiado' : m));
    } catch { toast.show('No se encontró el texto del PR'); }
    return;
  }
  if (a.act === 'view') { location.hash = href(a.arg as Page); return; }
  if (a.act === 'session') { location.hash = href('sesiones', { id: a.arg }); return; }
  if (a.act === 'run') { location.hash = href('corridas', { id: a.arg }); return; }
  // Writing the plan or working a ticket now happens in a v2 session; the rest still lives in the office.
  const [char, key] = a.arg.split(':');
  if (a.act === 'console' && key && char === 'implementer') {
    try { const r = await startRun(key, 'auto'); location.hash = href('corridas', { id: r.id }); } catch (e) { toast.show((e as Error).message); }
    return;
  }
  if (a.act === 'console' && key && (char === 'sprint' || char === 'specwriter')) {
    try { const s = await startSession(char === 'sprint' ? 'ticket' : 'spec', key, 'auto'); location.hash = href('sesiones', { id: s.id }); }
    catch (e) { toast.show((e as Error).message); }
    return;
  }
  if (a.act === 'open') { location.hash = href('tablero', { q: a.arg }); return; }
  // Triage, implementation, hours and the other characters still run from the office's console.
  location.href = '?oficina';
}
export const actionLabel = (a: WorkAction): string => {
  const char = a.arg.split(':')[0];
  if (a.act === 'console' && char === 'implementer') return 'Llevarlo por el flujo';
  return a.act === 'console' && char !== 'sprint' && char !== 'specwriter' ? `${a.label} · en la oficina` : a.label;
};

export function Shell({ children }: { children: ReactNode }) {
  const route = useRoute();
  const inbox = useInbox();
  const t = useStore(toast);
  const v = v2Store.data;
  const u = v ? v.usage : null;
  return (
    <div className="v2">
      <aside className="side" aria-label="Navegación">
        <div className="brand"><span className="brand-mark" aria-hidden="true">AO</span>Agent Office</div>
        <nav className="nav">
          {NAV.map((n) => (
            <a key={n.page} href={href(n.page)} aria-current={route.page === n.page ? 'page' : undefined}>
              {n.label}
              {n.page === 'inicio' && inbox.length > 0 && <span className="count">{inbox.length}</span>}
              {n.soon && <span className="soon">{n.soon}</span>}
            </a>
          ))}
          <a href="?oficina">Oficina 3D</a>
        </nav>
        <div className="side-foot">
          <span style={{ display: 'flex', alignItems: 'center', gap: 8 }}>
            <span className={'dot ' + (v2Store.connected ? 'on' : 'off')} />
            <span className="mono" style={{ flexGrow: 1 }}>{v ? v.machine.name : '—'}</span>
            {v2Store.connected ? 'conectada' : 'sin conexión'}
          </span>
          <span className="meta">
            {v && v.machine.auth === 'apiKey' ? 'API key' : 'Tu plan'} · 5 h {pct(u?.fiveHour?.pct)} · semana {pct(u?.sevenDay?.pct)}
          </span>
        </div>
      </aside>
      <main className="main" id="main">{children}</main>
      {t.msg && <div className="toast" role="status" aria-live="polite">{t.msg}</div>}
    </div>
  );
}
