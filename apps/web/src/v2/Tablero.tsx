// Board: every ticket of the sprint in its phase column, with whose turn it is. ?q= filters (links from the inbox).
import { useState } from 'react';
import type { BoardCard, CardTone } from '@office/business-stratis/web';
import { boardColumns } from '@office/business-stratis/web';
import { useStore } from '../app/context.tsx';
import { summaryStore } from '../state/summary.ts';
import { hasToken } from '../lib/util.ts';
import { href, useRoute } from './router.ts';
import { startRun } from './runs.ts';
import { toast, v2Store } from './state.ts';

const DOT: Record<CardTone, string> = { action: 'wait', fail: 'fail', running: 'run', waiting: 'off', idle: '' };
const LIVE = ['queued', 'running', 'awaiting', 'paused', 'stale'];

function Card({ c, done }: { c: BoardCard; done?: boolean }) {
  useStore(v2Store);
  const run = (v2Store.data ? v2Store.data.runs : []).find((r) => r.key === c.key && LIVE.includes(r.state));
  const start = async () => {
    try { const r = await startRun(c.key, 'auto'); location.hash = href('corridas', { id: r.id }); } catch (e) { toast.show((e as Error).message); }
  };
  return (
    <article className={'card ' + c.tone}>
      <div style={{ display: 'flex', alignItems: 'center', gap: 8 }}>
        <span className="mono meta" style={{ flexGrow: 1 }}>{c.key}</span>
        {c.repo && <span className="tag">{c.repo}</span>}
      </div>
      <span style={{ fontWeight: 500, lineHeight: 1.4 }}>{c.summary || 'Sin resumen'}</span>
      <span className="card-state"><span className={'dot ' + DOT[c.tone]} />{c.state}</span>
      {c.jiraStatus && <span className="meta">Jira: {c.jiraStatus}</span>}
      {!done && (
        <div className="card-actions">
          {run
            ? <a className="btn sm" href={href('corridas', { id: run.id })}>Ver corrida · {run.step || run.state}</a>
            : <button type="button" className="btn sm" disabled={!hasToken()} onClick={start}>Iniciar flujo</button>}
        </div>
      )}
    </article>
  );
}

export function Tablero() {
  useStore(summaryStore);
  const route = useRoute();
  const [scope, setScope] = useState<'actual' | 'todo'>('actual');
  const [query, setQuery] = useState(() => route.params.get('q') || '');
  const [showDone, setShowDone] = useState(false);
  const cols = boardColumns(summaryStore.data, { scope, query });
  const done = cols.find((c) => c.id === 'terminado')!;
  const sprint = summaryStore.data && summaryStore.data.sprint.state === 'ok' ? summaryStore.data.sprint.current : null;
  return (
    <div className="page" style={{ maxWidth: 'none' }}>
      <header className="page-head">
        <h1>Tablero{sprint ? ` · ${sprint.name}` : ''}</h1>
        <div style={{ display: 'flex', gap: 6 }} role="group" aria-label="Alcance">
          <button type="button" className="chip" aria-pressed={scope === 'actual'} onClick={() => setScope('actual')}>Sprint</button>
          <button type="button" className="chip" aria-pressed={scope === 'todo'} onClick={() => setScope('todo')}>Todo</button>
        </div>
        <label style={{ width: 220 }}>
          <span className="sr-only">Buscar</span>
          <input className="input" type="search" placeholder="Buscar SED-… o texto" value={query} onChange={(e) => setQuery(e.target.value)} />
        </label>
      </header>

      <div className="board">
        {cols.filter((c) => c.id !== 'terminado').map((c) => (
          <section key={c.id} className="col" aria-label={c.title}>
            <div className="col-head"><h2 className="cap" style={{ flexGrow: 1 }}>{c.title}</h2><span className="mono meta">{c.cards.length}</span></div>
            {c.cards.map((card) => <Card key={card.key} c={card} />)}
            {c.cards.length === 0 && <p className="meta" style={{ margin: 0, padding: '8px 2px' }}>Nada aquí.</p>}
          </section>
        ))}
      </div>

      <section style={{ display: 'flex', flexDirection: 'column', gap: 10 }}>
        <button type="button" className="btn" style={{ alignSelf: 'flex-start' }} aria-expanded={showDone} onClick={() => setShowDone(!showDone)}>
          {showDone ? 'Ocultar' : 'Ver'} terminados · {done.cards.length}
        </button>
        {showDone && <div className="live">{done.cards.map((card) => <Card key={card.key} c={card} done />)}</div>}
      </section>
    </div>
  );
}
