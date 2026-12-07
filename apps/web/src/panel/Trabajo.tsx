// Trabajo: every ticket as a 6-step journey, grouped by whose turn it is; opening one shows its whole journey.
import { useState } from 'react';
import { GROUPS, STEPS, STEP_DONE, STEP_LATER, stepLabel, workItems, type WorkItem } from '@office/business-stratis/web';
import { fmtTime } from '../lib/util.ts';
import { summaryStore } from '../state/summary.ts';
import { useStore, useUi, type ScopeMode } from '../app/context.tsx';
import { inScope, sprintOn } from '../app/scope.ts';
import { useActions } from './actions.ts';

const SCOPES: [ScopeMode, string][] = [['actual', 'Este sprint'], ['sprints', '+ anterior'], ['todo', 'Todos']];

function Journey({ w }: { w: WorkItem }) {
  return (
    <div className="journey" role="img" aria-label={`Paso ${Math.min(w.cur + 1, 6)} de 6: ${STEPS[Math.min(w.cur, 5)]}`}>
      {STEPS.map((_, i) => <i key={i} className={i < w.cur ? 'done' : i === w.cur ? (w.fail ? 'fail' : 'cur') : ''} />)}
    </div>
  );
}

export function Trabajo() {
  const ui = useUi();
  const sum = useStore(summaryStore);
  const d = sum.data;
  const [query, setQuery] = useState('');
  const [searchOpen, setSearchOpen] = useState(false);
  const [unfolded, setUnfolded] = useState<Set<string>>(new Set());
  if (ui.openKey) return <Detail />;
  const q = query.trim().toLowerCase();
  const items = workItems(d).filter((w) => inScope(d, ui.scopeMode, w) && (!q || `${w.key} ${w.summary}`.toLowerCase().includes(q)));
  const hl = (chars: string) => (ui.selected && chars.split(' ').includes(ui.selected) ? ' hl' : '');
  const toggleFold = (id: string) => setUnfolded((s) => { const n = new Set(s); if (n.has(id)) n.delete(id); else n.add(id); return n; });

  const groups = GROUPS.map((g) => {
    const rows = items.filter((w) => w.group === g.id).sort((a, b) => a.prio - b.prio || String(b.ts).localeCompare(String(a.ts)));
    if (!rows.length) return null;
    const folded = g.fold != null && !unfolded.has(g.id) && !q;
    const head = <h2 className="p-h2">{g.title} <span className="p-count">· {rows.length}</span></h2>;
    if (folded) {
      return (
        <section className="p-sec" key={g.id}>
          <button type="button" className="p-fold" aria-expanded="false" onClick={() => toggleFold(g.id)}>
            <span><strong>{g.title} · {rows.length}</strong>{g.fold ? <span>{g.fold}</span> : null}</span><span className="p-fold-v">ver</span>
          </button>
        </section>
      );
    }
    const big = g.id === 'tuyo';
    return (
      <section className="p-sec" key={g.id}>
        {g.fold != null ? <button type="button" className="p-fold-h" aria-expanded="true" onClick={() => toggleFold(g.id)}>{head}<span className="p-fold-v">ocultar</span></button> : head}
        {rows.map((w) => (
          <button key={w.key} type="button" className={'p-work' + (big ? ' big' : '') + hl(w.chars)} data-chars={w.chars} data-key={w.key} onClick={() => { ui.setOpenKey(w.key); const v = document.getElementById('views'); if (v) v.scrollTop = 0; }}>
            <span className="p-work-h"><strong>{w.summary || 'Sin título (solo en los registros)'}</strong><span className="p-key">{w.key}</span></span>
            {big ? <Journey w={w} /> : null}
            <span className="p-work-t"><b className={w.fail ? 'fail' : big ? 'accent' : ''}>{stepLabel(w)}</b> — {w.text}</span>
          </button>
        ))}
      </section>
    );
  }).filter(Boolean);

  return (
    <div id="work-list" className="p-col">
      <div className="p-title"><h1>Trabajo</h1><p>Cada ticket recorre 6 pasos. Aquí ves en cuál va y a quién le toca.</p></div>
      <div className="p-tools">
        <div className="p-seg" role="group" aria-label="Qué tickets ver" id="scope-seg">
          {sprintOn(d)
            ? SCOPES.map(([id, l]) => <button key={id} type="button" aria-pressed={ui.scopeMode === id} onClick={() => ui.setScopeMode(id)}>{l}</button>)
            : <span className="p-seg-off">Sin datos de sprint: se muestra todo</span>}
        </div>
        <button type="button" className="p-icon" id="search-toggle" aria-label="Buscar un ticket" aria-expanded={searchOpen}
          onClick={() => { if (searchOpen) setQuery(''); setSearchOpen(!searchOpen); }}>
          <svg viewBox="0 0 24 24" aria-hidden="true"><circle cx="11" cy="11" r="7" /><path d="M20 20l-3.5-3.5" /></svg>
        </button>
      </div>
      {searchOpen ? (
        <div id="search-row"><label className="sr-only" htmlFor="ticket-search">Buscar ticket</label>
          <input className="p-input" id="ticket-search" type="search" placeholder="Número (SED-…) o palabras del título" autoComplete="off" autoFocus value={query} onChange={(e) => setQuery(e.target.value)} />
        </div>
      ) : null}
      <div id="work-groups" className="p-col">
        {groups.length ? groups : <p className="p-empty">{q ? 'Ningún ticket coincide con la búsqueda.' : 'No hay tickets en este alcance.'}</p>}
      </div>
    </div>
  );
}

function Detail() {
  const ui = useUi();
  const sum = useStore(summaryStore);
  const run = useActions();
  const [planOpen, setPlanOpen] = useState(false);
  const d = sum.data;
  const w = workItems(d).find((x) => x.key === ui.openKey);
  const back = <button type="button" className="p-back" onClick={() => ui.setOpenKey(null)}>‹ Trabajo</button>;
  if (!w) return <div id="work-detail" className="p-col">{back}<p className="p-empty">No encontré {ui.openKey}.</p></div>;
  const s = w.s; const t = w.t;
  const tone = w.fail ? 'fail' : w.group === 'tuyo' ? 'accent' : 'quiet';
  const meta = [w.key, w.type, w.repo, w.scope === 'actual' ? 'sprint actual' : w.scope === 'anterior' ? 'sprint anterior' : w.scope === 'fix' ? 'fix del backlog' : null, w.jiraStatus ? `Jira: ${w.jiraStatus}` : null].filter(Boolean).join(' · ');
  const status = w.group === 'terminado' ? 'Este ticket ya terminó su recorrido.' : w.text;
  const byNora = !!t && ((t.labels || []).includes('ia-triage') || (t.stages || []).some((x) => /triado|seguimiento/.test(x)));
  const evs = d ? d.events.filter((e) => e.key === w.key).slice(0, 8) : [];
  const jira = d && d.jiraUrl ? `${d.jiraUrl}/browse/${encodeURIComponent(w.key)}` : null;

  return (
    <div id="work-detail" className="p-col">
      {back}
      <div className="p-title"><span className="p-key">{meta}</span><h1>{w.summary || w.key}</h1></div>
      <section className={'p-status-box ' + tone} aria-label="Qué pasa ahora">
        <strong>{w.cur >= 6 ? 'Terminado' : (w.fail ? 'Se detuvo en el ' : 'Va en el ') + `paso ${w.cur + 1}: ${STEPS[w.cur].toLowerCase()}`}</strong>
        <p>{status}</p>
        {(w.action && w.action.act !== 'open') || (w.fail && w.cur === 4) || (w.cur === 5 && t && t.branch) ? (
          <div className="p-card-a">
            {w.action && w.action.act !== 'open' ? <button type="button" className="btn" onClick={() => run(w.action!)}>{w.action.label}</button> : null}
            {w.fail && w.cur === 4 ? <button type="button" className="btn" onClick={() => ui.openConsole('implementer', w.key)}>Hacerlo con Leo</button> : null}
            {w.cur === 5 && t && t.branch ? <span className="p-note">Rama: <code>{t.branch}</code></span> : null}
          </div>
        ) : null}
      </section>
      <section className="p-sec"><h2 className="p-h2">Su recorrido</h2>
        <ol className="p-steps">
          {STEPS.map((name, i) => {
            const st = i < w.cur ? 'done' : i === w.cur ? (w.fail ? 'fail' : 'cur') : '';
            const plain = i < w.cur ? (i === 1 && !byNora ? 'Se analizó el ticket.' : STEP_DONE[i]) : i === w.cur ? w.text : STEP_LATER[i];
            const planStep = i === 3 && s && i <= w.cur;
            return (
              <li key={i} className={st}>
                <span className="p-step-dot">{st === 'done' ? '✓' : st === 'fail' ? '!' : ''}</span>
                <div>
                  <strong>{name}</strong>
                  <p>{planStep ? <>{i < w.cur ? 'Plan escrito' : 'Plan'}: “{s!.title || s!.folder}”. <button type="button" className="link" onClick={() => setPlanOpen(!planOpen)}>{planOpen ? 'Ocultar resumen' : 'Leer resumen'}</button></> : plain}</p>
                  {i === 3 && s && planOpen ? (
                    <div className="p-plan">
                      {s.objective ? <p><b>Objetivo:</b> {s.objective}</p> : null}
                      {s.expected ? <p><b>Resultado esperado:</b> {s.expected}</p> : null}
                      <p><b>Criterios:</b> {s.criteria ? `${s.criteria.done} de ${s.criteria.total} cumplidos` : 'sin lista de criterios'} · <b>Validación:</b> {s.validation ? `${s.validation.ok} ✓ · ${s.validation.warn} ⚠ · ${s.validation.fail} ✗ (${s.validation.date})` : 'sin validar'}</p>
                      <p className="p-note">Archivo: <code>{s.path}</code></p>
                    </div>
                  ) : null}
                </div>
              </li>
            );
          })}
        </ol>
      </section>
      {evs.length ? (
        <section className="p-sec"><h2 className="p-h2">Lo que ha pasado</h2>
          <ul className="p-feed">{evs.map((e, i) => <li key={i}><time>{fmtTime(e.ts)}</time><span><b>{e.pipeline === 'triage' ? 'Nora' : e.pipeline === 'autoimpl' ? 'Bruno' : ''}</b> {e.label}{e.detail ? ` · ${e.detail}` : ''}</span></li>)}</ul>
        </section>
      ) : null}
      <div className="p-links">
        {jira ? <a className="btn ghost" href={jira} target="_blank" rel="noopener">Abrir en Jira</a> : null}
        <button type="button" className="btn ghost" onClick={() => ui.openConsole('hours', w.key)}>Registrar horas</button>
        {w.group !== 'terminado' ? <button type="button" className="btn ghost" onClick={() => ui.openConsole('specwriter', w.key)}>Hablar con Sofía</button> : null}
      </div>
    </div>
  );
}
