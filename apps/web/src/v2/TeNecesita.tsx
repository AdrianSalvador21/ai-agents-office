// Start page: "what do you want to do" (sessions arrive in F2), everything that waits for you, and what is running.
import { useState } from 'react';
import type { InboxItem } from '@office/business-stratis/web';
import { CHAR_LABEL } from '@office/business-stratis/web';
import { useStore } from '../app/context.tsx';
import { summaryStore } from '../state/summary.ts';
import { consoleStore } from '../state/console.ts';
import { rel } from '../lib/util.ts';
import { actionLabel, runAction, useInbox } from './Shell.tsx';
import { v2Store } from './state.ts';

const MODES = ['Idea', 'Ticket', 'Spec', 'Pregunta'] as const;
const ICON: Record<InboxItem['kind'], string> = {
  pregunta: '?', decision: '?', fallo: '!', pr: '↗', plan: '¶', implementar: '›', 'sin-senal': '·', limite: '%',
};

function greeting(): string {
  const h = new Date().getHours();
  return h < 12 ? 'Buenos días' : h < 19 ? 'Buenas tardes' : 'Buenas noches';
}

function Item({ it }: { it: InboxItem }) {
  return (
    <li className={'item ' + it.tone}>
      <span className="kind" aria-hidden="true">{ICON[it.kind]}</span>
      <div className="item-body">
        <div className="meta"><span className="mono">{it.meta}</span>{it.ts ? ` · ${rel(it.ts)}` : ''}</div>
        <span className="item-title">{it.title}</span>
        {it.text && <span className="item-text">{it.text}</span>}
        {it.action && (
          <div className="item-actions">
            <button type="button" className="btn pri" onClick={() => runAction(it.action!)}>{actionLabel(it.action)}</button>
          </div>
        )}
      </div>
    </li>
  );
}

export function TeNecesita() {
  const [mode, setMode] = useState<(typeof MODES)[number]>('Ticket');
  const inbox = useInbox();
  useStore(summaryStore); useStore(consoleStore); useStore(v2Store);
  const data = summaryStore.data;
  const running = [
    ...(data ? data.active : []).map((a) => ({ id: a.pipeline + a.key, title: `${a.key} · ${a.pipeline === 'triage' ? 'triage' : 'AutoImpl'}`, since: a.since })),
    ...consoleStore.threads.filter((t) => t.status === 'thinking').map((t) => ({ id: t.id, title: `${CHAR_LABEL[t.char] || t.skill}${t.arg ? ' · ' + t.arg : ''}`, since: t.updated })),
    ...(v2Store.data ? v2Store.data.runs : []).filter((r) => r.state === 'running').map((r) => ({ id: r.id, title: `${r.key} · ${r.step}`, since: r.updatedAt })),
  ];
  return (
    <div className="page">
      <section style={{ display: 'flex', flexDirection: 'column', gap: 14 }}>
        <h1 style={{ margin: 0, fontSize: 24, fontWeight: 600, letterSpacing: '-.015em' }}>{greeting()}</h1>
        <form className="ask" onSubmit={(e) => e.preventDefault()}>
          <label htmlFor="ask" className="cap">Qué quieres hacer</label>
          <textarea id="ask" rows={2} placeholder="Pega un ticket, describe una idea o pide un spec. Ej. “SED-1840”" />
          <div className="ask-row">
            <div className="modes" role="radiogroup" aria-label="Modo">
              {MODES.map((m) => (
                <button key={m} type="button" className="chip" role="radio" aria-checked={mode === m} onClick={() => setMode(m)}>{m}</button>
              ))}
            </div>
            <span className="meta">Las sesiones llegan en F2; hoy se abren en la oficina.</span>
            <a className="btn" href="?oficina">Abrir la Consola</a>
          </div>
        </form>
      </section>

      <section style={{ display: 'flex', flexDirection: 'column', gap: 12 }}>
        <h2 className="cap">Te necesita · {inbox.length}</h2>
        <div className="box">
          {inbox.length
            ? <ul className="inbox">{inbox.map((it) => <Item key={it.id} it={it} />)}</ul>
            : <p className="empty">{data ? 'Nada te espera por ahora.' : 'Cargando…'}</p>}
        </div>
      </section>

      {running.length > 0 && (
        <section style={{ display: 'flex', flexDirection: 'column', gap: 12 }}>
          <h2 className="cap">Corriendo ahora</h2>
          <div className="live">
            {running.map((r) => (
              <div key={r.id} className="live-card">
                <span style={{ display: 'flex', alignItems: 'center', gap: 8 }}>
                  <span className="dot run" /><span className="mono" style={{ fontSize: 12, flexGrow: 1 }}>{r.title}</span>
                </span>
                <span className="meta">desde {rel(r.since)}</span>
              </div>
            ))}
          </div>
        </section>
      )}
    </div>
  );
}
