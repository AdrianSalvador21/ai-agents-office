// Runs: the list and one run in detail — its steps, what it waits for from you (approve or comment the plan, answer,
// choose findings, verify criteria), and its artifacts: ledger, plan, criteria with evidence, diff, review and PR.
import { useEffect, useMemo, useState } from 'react';
import type { Finding, Run, RunLogEntry, StepId } from '@office/core';
import { useStore } from '../app/context.tsx';
import { copyText, md, rel } from '../lib/util.ts';
import { href, useRoute } from './router.ts';
import { answerRun, cancelRun, cleanupRun, pushRun, resumeRun, runView, type Answer } from './runs.ts';
import { toast, v2Store } from './state.ts';

const STEP: Record<StepId, string> = { enrich: 'enrich', plan: 'plan', critico: 'crítico', implement: 'implement', integrador: 'integrador', 'code-review': 'code-review', qa: 'qa', release: 'release' };
const STATE: Record<Run['state'], { text: string; dot: string }> = {
  queued: { text: 'en cola', dot: '' }, running: { text: 'trabajando', dot: 'run' }, awaiting: { text: 'espera tu decisión', dot: 'wait' },
  paused: { text: 'pausada', dot: 'off' }, stale: { text: 'sin señal', dot: 'off' }, failed: { text: 'falló', dot: 'fail' }, done: { text: 'terminada', dot: 'on' }, cancelled: { text: 'cancelada', dot: '' },
};
const TABS = [['libro', 'Libro'], ['plan', 'Plan'], ['criterios', 'Criterios'], ['diff', 'Diff'], ['revision', 'Revisión'], ['pr', 'PR']] as const;
type Tab = (typeof TABS)[number][0];

const act = async (fn: () => Promise<unknown>, ok?: string) => {
  try { await fn(); if (ok) toast.show(ok); await runView.load(true); } catch (e) { toast.show((e as Error).message); }
};

function List({ current }: { current: string | null }) {
  useStore(v2Store);
  const runs = v2Store.data ? v2Store.data.runs : [];
  return (
    <aside className="s-list" aria-label="Corridas">
      <ul className="s-items">
        {runs.map((r) => (
          <li key={r.id}>
            <a href={href('corridas', { id: r.id })} aria-current={r.id === current ? 'true' : undefined} className="s-item">
              <span className="s-item-title">{r.title && r.title !== r.key ? r.title : r.key}</span>
              <span className="meta" style={{ display: 'flex', alignItems: 'center', gap: 6 }}>
                <span className={'dot ' + STATE[r.state].dot} />
                {[r.key, r.step ? STEP[r.step] : STATE[r.state].text, r.iteration > 1 ? `vuelta ${r.iteration}` : null, r.automatic ? 'automática' : null].filter(Boolean).join(' · ')} · {rel(r.updatedAt)}
              </span>
            </a>
          </li>
        ))}
        {!runs.length && <li className="meta" style={{ padding: '10px 4px' }}>Aún no hay corridas. Inicia una desde Te necesita (modo Flujo) o desde el Tablero.</li>}
      </ul>
    </aside>
  );
}

function Steps({ run }: { run: Run }) {
  const cur = run.step ? run.steps.indexOf(run.step) : run.state === 'done' ? run.steps.length : -1;
  return (
    <div className="r-steps" aria-label="Pasos">
      {run.steps.map((s, i) => {
        const cls = i < cur ? 'done' : i === cur ? (run.state === 'failed' ? 'fail' : run.state === 'awaiting' ? 'wait' : run.state === 'running' ? 'run' : 'cur') : '';
        return <span key={s} className={'r-step ' + cls}><span className="r-bar" />{STEP[s]}</span>;
      })}
    </div>
  );
}

function Pending({ run }: { run: Run }) {
  const a = runView.artifacts;
  const p = run.pending;
  const [text, setText] = useState('');
  const [picked, setPicked] = useState<string[] | null>(null);
  const [verdict, setVerdict] = useState<Record<string, 'pasa' | 'falla'>>({});
  useEffect(() => { setText(''); setPicked(null); setVerdict({}); }, [run.id, run.updatedAt]);
  if (run.state !== 'awaiting' || !p) return null;
  const send = (x: Answer, ok: string) => act(() => answerRun(run.id, x), ok);
  const box = (label: string, placeholder: string) => (
    <label style={{ display: 'flex', flexDirection: 'column', gap: 6 }}>
      <span className="cap">{label}</span>
      <textarea className="input r-text" rows={3} value={text} onChange={(e) => setText(e.target.value)} placeholder={placeholder} maxLength={4000} />
    </label>
  );
  return (
    <section className="r-pending" aria-label="Tu decisión">
      {p.kind !== 'question' && <strong>{run.reason}</strong>}
      {p.kind === 'plan' && a && (
        <>
          <span className="meta">{a.subtasks.length} subtareas · {a.criteria.length} criterios. El plan completo está en la pestaña Plan.</span>
          <ol className="r-list">{a.subtasks.map((s) => <li key={s.id}>{s.title} <span className="meta mono">{s.files.join(', ')}</span></li>)}</ol>
          {box('Comentario (opcional)', 'Qué cambiarías del plan. Se lo paso al paso plan y lo vuelve a escribir.')}
          <div className="item-actions">
            <button type="button" className="btn pri" onClick={() => send({ action: 'approve' }, 'Plan aprobado')}>Aprobar plan</button>
            <button type="button" className="btn" disabled={!text.trim()} onClick={() => send({ action: 'comment', text }, 'Comentario enviado')}>Pedir cambios</button>
          </div>
        </>
      )}
      {p.kind === 'question' && (
        <>
          <span className="cap">Duda en {STEP[p.step]}</span>
          <div className="md" dangerouslySetInnerHTML={{ __html: md(p.question) }} />
          {p.options && p.options.length > 0 && (
            <div style={{ display: 'flex', gap: 8, flexWrap: 'wrap' }}>
              {p.options.map((o) => (
                <button key={o} type="button" className={'opt' + (/recomendad/i.test(o) ? ' rec' : '')} onClick={() => send({ action: 'reply', text: o.replace(/\s*\(recomendad[oa]\)\s*/i, ' ').trim() }, 'Respuesta enviada')}>{o}</button>
              ))}
            </div>
          )}
          {box(p.options && p.options.length ? 'U otra respuesta' : 'Tu respuesta', 'Responde para que el paso continúe')}
          <div className="item-actions"><button type="button" className="btn pri" disabled={!text.trim()} onClick={() => send({ action: 'reply', text }, 'Respuesta enviada')}>Responder y seguir</button></div>
        </>
      )}
      {p.kind === 'findings' && (() => {
        const sel = picked ?? p.findings.map((f) => f.id);
        return (
          <>
            <span className="meta">Quien revisó no corrige: lo que elijas vuelve como subtarea para otro agente.</span>
            <ul className="r-list plain">{p.findings.map((f: Finding) => (
              <li key={f.id}><label style={{ display: 'flex', gap: 10, alignItems: 'flex-start' }}>
                <input type="checkbox" checked={sel.includes(f.id)} onChange={(e) => setPicked(e.target.checked ? [...sel, f.id] : sel.filter((x) => x !== f.id))} />
                <span><span className={'sev ' + f.severity}>{f.severity}</span> {f.title} <span className="meta mono">{f.file}{f.line ? ':' + f.line : ''} · {f.reviewer}</span><br /><span className="meta">{f.detail}</span></span>
              </label></li>
            ))}</ul>
            <div className="item-actions">
              <button type="button" className="btn pri" disabled={!sel.length} onClick={() => send({ action: 'fix', ids: sel }, 'Se corregirán')}>Corregir seleccionados</button>
              <button type="button" className="btn" onClick={() => send({ action: 'skip' }, 'Sigue sin corregir')}>Seguir sin corregir</button>
            </div>
          </>
        );
      })()}
      {p.kind === 'manual' && a && (
        <>
          <span className="meta">Estos criterios no tienen un comando que el sistema pueda correr. Pruébalos y marca el resultado.</span>
          <ul className="r-list plain">{p.criteria.map((id) => { const k = a.criteria.find((c) => c.id === id); return (
            <li key={id} style={{ display: 'flex', gap: 10, alignItems: 'center', flexWrap: 'wrap' }}>
              <span className="mono">{id}</span><span style={{ flexGrow: 1 }}>{k ? k.titulo : ''}<br /><span className="meta">Esperado: {k?.esperado}</span></span>
              <button type="button" className="chip" aria-pressed={verdict[id] === 'pasa'} onClick={() => setVerdict({ ...verdict, [id]: 'pasa' })}>Pasa</button>
              <button type="button" className="chip" aria-pressed={verdict[id] === 'falla'} onClick={() => setVerdict({ ...verdict, [id]: 'falla' })}>Falla</button>
            </li>); })}</ul>
          <div className="item-actions"><button type="button" className="btn pri" disabled={Object.keys(verdict).length < p.criteria.length} onClick={() => send({ action: 'verify', results: verdict }, 'Resultado guardado')}>Guardar y seguir</button></div>
        </>
      )}
      {p.kind === 'stop' && (
        <>
          <pre className="r-pre">{p.why}</pre>
          {box('Indicación (opcional)', 'Qué debe intentar distinto al reintentar')}
          <div className="item-actions">
            <button type="button" className="btn pri" onClick={() => send({ action: 'retry', text }, 'Reintentando')}>Reintentar el paso</button>
            <button type="button" className="btn" onClick={() => act(() => cancelRun(run.id), 'Corrida cancelada')}>Cancelar corrida</button>
          </div>
        </>
      )}
    </section>
  );
}

function Ledger({ log }: { log: RunLogEntry[] }) {
  const rows = useMemo(() => log.filter((e) => e.type === 'ledger' || e.type === 'agent' || e.type === 'lost'), [log]);
  const tools = log.filter((e) => e.type === 'tool').length;
  return (
    <div style={{ display: 'flex', flexDirection: 'column' }}>
      <span className="meta" style={{ padding: '0 0 8px' }}>{tools} herramientas usadas en total. Cada agente lee este libro antes de empezar.</span>
      {rows.map((e) => {
        const p = e.payload as Record<string, unknown>;
        const text = e.type === 'agent' ? `Agente ${p.model} · ${p.effort} · ${p.turns} pasos${p.costUsd ? ` · ≈ $${Number(p.costUsd).toFixed(2)}` : ''}${p.error ? ` · ${p.error}` : ''}` : e.type === 'lost' ? 'La máquina dejó de responder' : String(p.text || '');
        return (
          <div key={e.id} className="r-row">
            <span className="mono meta">{new Date(e.ts).toLocaleTimeString('es-MX', { hour: '2-digit', minute: '2-digit' })}</span>
            <span className="mono meta">{String(p.step || 'corrida')}</span>
            <span className={e.type === 'agent' ? 'meta' : ''}>{text}</span>
          </div>
        );
      })}
    </div>
  );
}

function Diff({ diff }: { diff: string | null }) {
  if (!diff || !diff.trim()) return <p className="meta">Todavía no hay diff (aparece en code-review).</p>;
  const lines = diff.replace(/\r/g, '').split('\n').slice(0, 4000);
  return (
    <div className="r-diff">{lines.map((l, i) => (
      <div key={i} className={'ln ' + (l.startsWith('+++') || l.startsWith('---') || l.startsWith('diff ') ? 'file' : l.startsWith('@@') ? 'hunk' : l.startsWith('+') ? 'add' : l.startsWith('-') ? 'del' : '')}>{l || ' '}</div>
    ))}</div>
  );
}

function Detail({ id }: { id: string }) {
  useStore(runView);
  useEffect(() => { runView.open(id); }, [id]);
  const [tab, setTab] = useState<Tab>('libro');
  const run = runView.run; const a = runView.artifacts;
  if (runView.error) return <div className="box empty">{runView.error}</div>;
  if (!run || !a) return <div className="box empty">Cargando la corrida…</div>;
  const live = ['queued', 'running', 'awaiting', 'paused', 'stale'].includes(run.state);
  return (
    <section className="s-thread" style={{ maxWidth: 980 }}>
      <header className="s-head">
        <div style={{ display: 'flex', flexDirection: 'column', gap: 4, minWidth: 0, flexGrow: 1 }}>
          <h1 style={{ margin: 0, fontSize: 19, fontWeight: 600 }}>{run.title && run.title !== run.key ? run.title : run.key}</h1>
          <span className="meta">{[run.key, `ruta ${run.route}`, run.repo, run.branch, run.iteration ? `vuelta ${run.iteration}` : null, run.machine, run.automatic ? 'automática' : 'manual'].filter(Boolean).join(' · ')}</span>
        </div>
        <span className="s-status"><span className={'dot ' + STATE[run.state].dot} />{STATE[run.state].text}</span>
        {(run.state === 'paused' || run.state === 'stale') && <button type="button" className="btn pri" onClick={() => act(() => resumeRun(run.id), 'Reanudada')}>Reanudar</button>}
        {live && <button type="button" className="btn" onClick={() => act(() => cancelRun(run.id), 'Corrida cancelada')}>Cancelar</button>}
        {run.state === 'done' && run.branch && <button type="button" className="btn pri" onClick={() => act(() => pushRun(run.id).then((r) => toast.show(`Rama subida: ${r.branch}`)))}>Subir rama</button>}
        {!live && <button type="button" className="btn" onClick={() => act(() => cleanupRun(run.id), 'Worktree borrado (la rama se queda)')}>Borrar worktree</button>}
      </header>
      <Steps run={run} />
      {run.state !== 'awaiting' && run.reason && <div className={'s-note' + (run.state === 'failed' ? ' fail' : '')}>{run.reason}</div>}
      <Pending run={run} />

      <div role="tablist" className="r-tabs">
        {TABS.map(([t, label]) => (
          <button key={t} type="button" role="tab" aria-selected={tab === t} className={'r-tab' + (tab === t ? ' on' : '')} onClick={() => setTab(t)}>
            {label}{t === 'criterios' && a.criteria.length ? ` · ${a.results.filter((r) => r.status === 'pasa').length}/${a.criteria.length}` : ''}{t === 'revision' && a.findings.length ? ` · ${a.findings.length}` : ''}
          </button>
        ))}
      </div>
      <div className="r-body">
        {tab === 'libro' && <Ledger log={runView.log} />}
        {tab === 'plan' && (
          <div style={{ display: 'flex', flexDirection: 'column', gap: 18 }}>
            {a.plan ? <div className="md" dangerouslySetInnerHTML={{ __html: md(a.plan) }} /> : <p className="meta">Todavía no hay plan.</p>}
            {a.subtasks.length > 0 && <div><h3 className="cap">Subtareas</h3><ol className="r-list">{a.subtasks.map((s) => <li key={s.id}><span className={'tag'}>{s.status}</span> {s.title} {s.kind === 'correccion' && <span className="meta">(corrección)</span>} <span className="meta mono">{s.files.join(', ')}</span>{s.reason ? <><br /><span className="meta">{s.reason}</span></> : null}</li>)}</ol></div>}
            {a.enrich && <details><summary className="cap" style={{ cursor: 'pointer' }}>Lo que encontró enrich</summary><div className="md" style={{ marginTop: 10 }} dangerouslySetInnerHTML={{ __html: md(a.enrich) }} /></details>}
          </div>
        )}
        {tab === 'criterios' && (a.criteria.length ? (
          <div className="r-crit">{a.criteria.map((k) => { const r = a.results.find((x) => x.id === k.id); return (
            <div key={k.id} className="r-row" style={{ gridTemplateColumns: '48px minmax(0,1fr) auto' }}>
              <span className="mono meta">{k.id}</span>
              <span>{k.titulo}<br /><span className="meta">{k.tipo}{k.comando ? ` · ${k.comando}` : ''} · esperado: {k.esperado}</span>{r && r.output ? <pre className="r-pre">{r.output}</pre> : null}</span>
              <span className={'sev ' + (r?.status === 'pasa' ? 'ok' : r?.status === 'falla' ? 'alta' : 'baja')}>{r ? r.status : 'sin correr'}</span>
            </div>); })}</div>
        ) : <p className="meta">Los criterios aparecen con el plan.</p>)}
        {tab === 'diff' && <Diff diff={a.diff} />}
        {tab === 'revision' && (a.findings.length ? (
          <ul className="r-list plain">{a.findings.map((f) => <li key={f.id}><span className={'sev ' + f.severity}>{f.severity}</span> {f.title} <span className="meta mono">{f.file}{f.line ? ':' + f.line : ''} · {f.reviewer}</span><br /><span className="meta">{f.detail}</span></li>)}</ul>
        ) : <p className="meta">Sin hallazgos (o la revisión no ha corrido).</p>)}
        {tab === 'pr' && (a.pr ? (
          <div style={{ display: 'flex', flexDirection: 'column', gap: 12 }}>
            <strong>{a.pr.title}</strong>
            <div className="md" dangerouslySetInnerHTML={{ __html: md(a.pr.description) }} />
            <div className="item-actions"><button type="button" className="btn" onClick={() => copyText(`${a.pr!.title}\n\n${a.pr!.description}`, (m) => toast.show(m))}>Copiar texto del PR</button></div>
          </div>
        ) : <p className="meta">El texto del PR lo escribe el paso release.</p>)}
      </div>
    </section>
  );
}

export function Corridas() {
  const route = useRoute();
  const id = route.params.get('id');
  useEffect(() => () => runView.open(null), []);
  return (
    <div className="s-page">
      <List current={id} />
      <div className="s-main">{id ? <Detail id={id} /> : (
        <div className="page" style={{ maxWidth: 760 }}>
          <header className="page-head"><h1>Corridas</h1></header>
          <p className="muted" style={{ margin: 0 }}>Una corrida lleva un ticket por su ruta: enrich, plan, implement, integrador, code-review, qa y release. Te pregunta cuando necesita una decisión y regresa sola cuando algo no se cumple. Nada se sube sin que lo pidas.</p>
        </div>
      )}</div>
    </div>
  );
}
