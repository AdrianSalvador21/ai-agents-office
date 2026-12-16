// Sessions: the list (yours from the app and from the terminal, searchable) and the open conversation. Tool calls
// fold into one line per burst, numbered options become buttons, and the reply box continues the same Claude
// session (also a terminal one, from its own folder).
import { useEffect, useMemo, useRef, useState, type KeyboardEvent } from 'react';
import type { SessionInfo, SessionMessage } from '@office/core';
import { parseOptions } from '@office/core';
import { useStore } from '../app/context.tsx';
import { md, rel } from '../lib/util.ts';
import { NewSession } from './NewSession.tsx';
import { href, useRoute } from './router.ts';
import { cancelSession, closeSession, replySession, sessionList, sessionView } from './sessions.ts';
import { toast, v2Store } from './state.ts';

const MODE: Record<SessionInfo['mode'], string> = { idea: 'Idea', ticket: 'Ticket', spec: 'Spec', pregunta: 'Pregunta' };
const SOURCE: Record<SessionInfo['source'], string> = { app: 'App', terminal: 'Terminal', headless: 'Automática' };
const STATUS: Record<SessionInfo['status'], { text: string; dot: string }> = {
  thinking: { text: 'trabajando…', dot: 'run' }, waiting: { text: 'espera tu respuesta', dot: 'wait' },
  idle: { text: 'lista', dot: 'on' }, error: { text: 'con error', dot: 'fail' }, cancelled: { text: 'cancelada', dot: '' },
};
const FILTERS = [{ id: 'app,terminal', label: 'Tuyas' }, { id: 'app', label: 'App' }, { id: 'terminal', label: 'Terminal' }, { id: 'headless', label: 'Automáticas' }];

function List({ current }: { current: string | null }) {
  const [q, setQ] = useState('');
  const [src, setSrc] = useState('app,terminal');
  useStore(sessionList); useStore(v2Store);
  // Reload when the filters change and whenever the state stream says sessions changed.
  const stamp = v2Store.data ? v2Store.data.sessions.map((s) => s.id + s.updatedAt).join('|') : '';
  useEffect(() => { const t = setTimeout(() => void sessionList.load(q, src), q ? 250 : 0); return () => clearTimeout(t); }, [q, src, stamp]);
  const items = sessionList.items;
  return (
    <aside className="s-list" aria-label="Sesiones">
      <label className="sr-only" htmlFor="s-q">Buscar sesiones</label>
      <input id="s-q" className="input" type="search" placeholder="Buscar por título o SED-…" value={q} onChange={(e) => setQ(e.target.value)} />
      <div style={{ display: 'flex', gap: 6, flexWrap: 'wrap' }} role="group" aria-label="Origen">
        {FILTERS.map((f) => <button key={f.id} type="button" className="chip" aria-pressed={src === f.id} onClick={() => setSrc(f.id)}>{f.label}</button>)}
      </div>
      <ul className="s-items">
        {(items || []).map((s) => (
          <li key={s.id}>
            <a href={href('sesiones', { id: s.id })} aria-current={s.id === current ? 'true' : undefined} className="s-item">
              <span className="s-item-title">{s.title || 'Sin título'}</span>
              <span className="meta" style={{ display: 'flex', alignItems: 'center', gap: 6 }}>
                <span className={'dot ' + STATUS[s.status].dot} />
                {[MODE[s.mode], s.key, s.origin ? `${SOURCE[s.origin]}, seguida aquí` : SOURCE[s.source], s.model].filter(Boolean).join(' · ')} · {rel(s.updatedAt)}
              </span>
            </a>
          </li>
        ))}
        {items && !items.length && <li className="meta" style={{ padding: '10px 4px' }}>Sin sesiones con ese filtro.</li>}
        {!items && <li className="meta" style={{ padding: '10px 4px' }}>Cargando…</li>}
      </ul>
    </aside>
  );
}

type Block = { kind: 'msg'; m: SessionMessage } | { kind: 'tools'; id: number; items: SessionMessage[] };
function blocks(messages: SessionMessage[]): Block[] {
  const out: Block[] = [];
  for (const m of messages) {
    const last = out[out.length - 1];
    if (m.role === 'tool') { if (last && last.kind === 'tools') last.items.push(m); else out.push({ kind: 'tools', id: m.id, items: [m] }); }
    else out.push({ kind: 'msg', m });
  }
  return out;
}

function Tools({ items, live }: { items: SessionMessage[]; live: boolean }) {
  const [open, setOpen] = useState(false);
  const lastLabel = items[items.length - 1].text;
  return (
    <div className="s-tools">
      <button type="button" className="s-tools-head" aria-expanded={open} onClick={() => setOpen(!open)}>
        <span className={'dot ' + (live ? 'run' : '')} />
        <span style={{ flexGrow: 1 }}>{live ? lastLabel : `Usó ${items.length} ${items.length === 1 ? 'herramienta' : 'herramientas'}`}</span>
        <span className="meta">{open ? 'ocultar' : 'ver'}</span>
      </button>
      {open && <ul>{items.map((t) => <li key={t.id} className="mono">{t.text}</li>)}</ul>}
    </div>
  );
}

function Thread({ id }: { id: string }) {
  useStore(sessionView);
  useEffect(() => { sessionView.open(id); }, [id]);
  const s = sessionView.session;
  const msgs = sessionView.messages;
  const [text, setText] = useState('');
  const [picked, setPicked] = useState<Record<number, string>>({});
  const [busy, setBusy] = useState(false);
  const end = useRef<HTMLDivElement>(null);
  useEffect(() => { end.current?.scrollIntoView({ block: 'end' }); }, [msgs.length, s?.status]);
  useEffect(() => { setPicked({}); }, [msgs.length]);
  const bl = useMemo(() => blocks(msgs), [msgs, msgs.length]);

  if (sessionView.error) return <div className="box empty">{sessionView.error}</div>;
  if (!s) return <div className="box empty">Cargando la sesión…</div>;

  const lastAssistant = [...msgs].reverse().find((m) => m.role === 'assistant');
  const groups = s.status === 'waiting' && lastAssistant ? parseOptions(lastAssistant.text) : [];
  const thinking = s.status === 'thinking';
  const canReply = !thinking && s.resumable && !busy;

  async function send(t: string) {
    if (!t.trim()) return;
    setBusy(true);
    try { await replySession(s!.id, t.trim()); setText(''); } catch (e) { toast.show((e as Error).message); } finally { setBusy(false); }
  }
  const sendPicked = () => send(groups.map((g, i) => `${g.question ? g.question + ': ' : ''}${picked[i] || '(sin respuesta)'}`).join('\n'));
  const onKey = (e: KeyboardEvent<HTMLTextAreaElement>) => { if (e.key === 'Enter' && (e.ctrlKey || e.metaKey)) void send(text); };

  return (
    <section className="s-thread" aria-label={s.title}>
      <header className="s-head">
        <div style={{ display: 'flex', flexDirection: 'column', gap: 4, minWidth: 0, flexGrow: 1 }}>
          <h1 style={{ margin: 0, fontSize: 19, fontWeight: 600, letterSpacing: '-.01em' }}>{s.title || 'Sin título'}</h1>
          <span className="meta">
            {[MODE[s.mode], s.key, s.origin ? `${SOURCE[s.origin]}, seguida aquí` : SOURCE[s.source], s.model, s.branch].filter(Boolean).join(' · ')}
            {s.turns ? ` · ${s.turns} pasos` : ''}
          </span>
        </div>
        <span className="s-status"><span className={'dot ' + STATUS[s.status].dot} />{STATUS[s.status].text}</span>
        {thinking && <button type="button" className="btn" onClick={() => cancelSession(s.id).catch((e) => toast.show(e.message))}>Cancelar</button>}
        {(s.status === 'waiting' || s.status === 'error') && <button type="button" className="btn" onClick={() => closeSession(s.id).catch((e) => toast.show(e.message))}>Cerrar</button>}
      </header>

      <div className="s-msgs">
        {bl.map((b, i) => b.kind === 'tools'
          ? <Tools key={'t' + b.id} items={b.items} live={thinking && i === bl.length - 1} />
          : b.m.role === 'user'
            ? <div key={b.m.id} className="s-user">{b.m.text}</div>
            : b.m.role === 'assistant'
              ? <div key={b.m.id} className="s-asst md" dangerouslySetInnerHTML={{ __html: md(b.m.text) }} />
              : <div key={b.m.id} className="meta">{b.m.text}</div>)}
        {thinking && (bl.length === 0 || bl[bl.length - 1].kind !== 'tools') && <div className="s-tools"><div className="s-tools-head"><span className="dot run" />Pensando…</div></div>}
        {s.note && s.status !== 'thinking' && <div className={'s-note' + (s.status === 'error' ? ' fail' : '')}>{s.note}</div>}

        {groups.length > 0 && (
          <div className="s-opts">
            {groups.map((g, gi) => (
              <div key={gi} style={{ display: 'flex', flexDirection: 'column', gap: 8 }}>
                {groups.length > 1 && g.question && <span style={{ fontWeight: 500 }}>{g.question}</span>}
                <div style={{ display: 'flex', gap: 8, flexWrap: 'wrap' }}>
                  {g.options.map((o) => (
                    <button key={o.n} type="button" className={'opt' + (o.rec ? ' rec' : '')} disabled={!canReply}
                      aria-pressed={groups.length > 1 ? picked[gi] === o.send : undefined}
                      onClick={() => (groups.length === 1 ? send(o.send) : setPicked({ ...picked, [gi]: o.send }))}>
                      {o.label}
                    </button>
                  ))}
                </div>
              </div>
            ))}
            {groups.length > 1 && <button type="button" className="btn pri" style={{ alignSelf: 'flex-start' }} disabled={!canReply || Object.keys(picked).length === 0} onClick={sendPicked}>Enviar respuestas</button>}
          </div>
        )}
        <div ref={end} className="s-end" />
      </div>

      <form className="s-reply" onSubmit={(e) => { e.preventDefault(); void send(text); }}>
        <label className="sr-only" htmlFor="s-reply">Escríbele a la sesión</label>
        <textarea id="s-reply" rows={2} value={text} onChange={(e) => setText(e.target.value)} onKeyDown={onKey} maxLength={8000} disabled={!s.resumable && !thinking}
          placeholder={thinking ? 'Espera a que termine el turno…' : !s.resumable ? 'Esta sesión no se puede continuar desde aquí.' : 'Responde o pide un cambio. Ctrl+Enter para enviar.'} />
        <button type="submit" className="btn pri" disabled={!canReply || !text.trim()}>{busy ? 'Enviando…' : 'Enviar'}</button>
      </form>
      {s.source !== 'app' && s.resumable && <span className="meta">Al responder, esta sesión de la terminal sigue aquí, en su misma carpeta y con su historial.</span>}
    </section>
  );
}

export function Sesiones() {
  const route = useRoute();
  const id = route.params.get('id');
  useEffect(() => () => sessionView.open(null), []);
  return (
    <div className="s-page">
      <List current={id} />
      <div className="s-main">
        {id ? <Thread id={id} /> : (
          <div className="page" style={{ maxWidth: 820 }}>
            <header className="page-head"><h1>Sesiones</h1></header>
            <NewSession autoFocus />
            <p className="meta" style={{ margin: 0 }}>Aquí también aparecen tus sesiones de la terminal de Claude Code; puedes continuarlas desde aquí.</p>
          </div>
        )}
      </div>
    </div>
  );
}
