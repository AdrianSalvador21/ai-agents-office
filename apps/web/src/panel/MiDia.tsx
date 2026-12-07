// Mi día: one page (1. daily · 2. meetings · 3. hours) and "Días anteriores" (past hours and dailies).
import type { JSX } from 'react';
import { useEffect, useRef, useState, type FormEvent } from 'react';
import type { HoursBlock, MyDayState } from '@office/core';
import { clock, copyText, fmtMin, hasToken, hmIso, MODE, mdLite } from '../lib/util.ts';
import { mydayStore } from '../state/myday.ts';
import { useStore, useUi } from '../app/context.tsx';

const ACTIVITIES = ['Implementación', 'Análisis', 'Documentación', 'QA', 'Reunión', 'Daily', 'Otro'];
const NO_TOKEN = 'Abre la URL con el token que imprime el servidor (…/?k=…) para usar estos botones.';
const canAct = () => hasToken() && MODE !== 'mock';
const dis = () => (canAct() ? {} : { disabled: true, title: NO_TOKEN });
const busy = (st: MyDayState, name: string) => !!(st.busy && st.busy.includes(name));
const weekend = (st: MyDayState) => { const d = new Date(st.date + 'T12:00:00').getDay(); return d === 0 || d === 6; };

export function MiDia() {
  const ui = useUi();
  const md = useStore(mydayStore);
  const [page, setPage] = useState<'hoy' | 'anteriores'>('hoy');
  useEffect(() => { if (ui.view === 'midia') mydayStore.load(); }, [ui.view]);
  // "Ver preparación" from Hoy: back to the day page.
  useEffect(() => { if (ui.meeting != null) setPage('hoy'); }, [ui.meeting]);
  const go = (p: 'hoy' | 'anteriores') => { setPage(p); if (p === 'anteriores') { mydayStore.dailies = null; mydayStore.loadDailies(); } const v = document.getElementById('views'); if (v) v.scrollTop = 0; };

  let body: JSX.Element;
  if (MODE === 'mock') body = <p className="empty">Mi día solo funciona con el servidor local (no en modo ejemplo).</p>;
  else if (!md.st) body = <p className="empty">{md.error || 'Cargando…'}</p>;
  else {
    const st = md.st;
    const err = md.error ? <p className="auto-err">{md.error}</p> : null;
    body = page === 'anteriores' ? (
      <>
        <button type="button" className="p-back" onClick={() => go('hoy')}>‹ Mi día</button>
        <div className="p-title"><h1>Días anteriores</h1><p>Tus dailies y las horas registradas de los últimos días.</p></div>{err}
        <section className="p-sec"><h2 className="p-h2">Horas</h2><PastHours st={st} /></section>
        <section className="p-sec"><h2 className="p-h2">Dailies</h2><History /></section>
      </>
    ) : (
      <>
        <div className="p-title row"><div><h1>Mi día</h1><p>{st.label || ''}</p></div><button type="button" className="link" onClick={() => go('anteriores')}>Días anteriores</button></div>{err}
        <section className="p-sec"><div className="p-sec-h"><h2>1. Tu daily</h2><span>{st.daily && st.daily.origin !== 'editado' ? 'borrador de Karen · puedes editarlo' : ''}</span></div><DailyEditor st={st} /></section>
        <section className="p-sec"><div className="p-sec-h"><h2>2. Tus reuniones</h2><span>Karen prepara cada una 1 h antes</span></div><Meetings st={st} /></section>
        <section className="p-sec"><div className="p-sec-h"><h2>3. Tus horas</h2><span>{weekend(st) ? '' : st.skipped ? 'hoy no se registran' : 'se registran solas a las 17:00'}</span></div><Hours st={st} /></section>
      </>
    );
  }
  return <div id="md-body" className="p-col">{body}</div>;
}

function DailyEditor({ st }: { st: MyDayState }) {
  const ui = useUi();
  const d = st.daily; const gen = busy(st, 'daily:' + st.date);
  const [draft, setDraft] = useState(d ? d.text : '');
  const [dirty, setDirty] = useState(false);
  // The poll never overwrites what you are typing.
  useEffect(() => { if (!dirty && d) setDraft(d.text); }, [d && d.text, dirty]);
  if (!d) {
    return (
      <div className="md-empty"><p>{gen ? 'Karen está escribiendo tu daily…' : 'Todavía no hay daily de hoy. Karen lo escribe a las 8:00, o cuando abres el tablero después de esa hora.'}</p>
        {gen ? null : <button type="button" className="btn" {...dis()} onClick={() => mydayStore.act('daily/regenerate', {}, ui.toast, 'Karen está escribiendo el daily')}>Generar ahora</button>}</div>
    );
  }
  const newer = d.generated && d.origin === 'editado' && d.generated !== d.text && d.generatedAt && d.savedAt && d.generatedAt > d.savedAt;
  const src = d.sources || [];
  const when = [gen ? 'Karen está escribiendo uno nuevo…' : d.generatedAt ? `Karen lo escribió a las ${clock(d.generatedAt)}` : '', d.savedAt ? `guardaste cambios a las ${clock(d.savedAt)}` : dirty ? 'tienes cambios sin guardar' : ''].filter(Boolean).join(' · ');
  const save = async () => { const r = await mydayStore.act('daily/save', { text: draft }, ui.toast, 'Daily guardado'); if (r) { setDirty(false); mydayStore.dailies = null; } };
  return (
    <>
      {when ? <p className="note">{when}</p> : null}
      <label className="sr-only" htmlFor="md-daily">Texto del daily</label>
      <textarea id="md-daily" className="md-text" spellCheck value={draft} onChange={(e) => { setDraft(e.target.value); setDirty(true); }} />
      <div className="md-acts">
        <button type="button" className="btn" onClick={() => copyText(draft, ui.toast)}>Copiar</button>
        <button type="button" className="btn ghost" {...dis()} onClick={save}>Guardar cambios</button>
        <button type="button" className="btn quiet" {...dis()} disabled={!canAct() || gen} onClick={() => { setDirty(false); mydayStore.act('daily/regenerate', {}, ui.toast, 'Karen está escribiendo el daily'); }}>Escribir otro</button>
      </div>
      {newer ? <p className="note">Karen escribió un borrador nuevo después de tu edición. <button type="button" className="link" onClick={() => mydayStore.act('daily/save', { text: d.generated }, ui.toast, 'Usando el borrador nuevo').then(() => setDirty(false))}>Usar el borrador nuevo</button></p> : null}
      {src.length ? <details className="md-src"><summary>De dónde sacó Karen esto ({src.length})</summary><ul>{src.map((s, i) => <li key={i}><span className="mono">{s.src}</span>{s.text}</li>)}</ul></details> : null}
      <p className="note">Llamadas, reuniones fuera de la agenda y temas personales no aparecen: agrégalos al editar.</p>
    </>
  );
}

function Meetings({ st }: { st: MyDayState }) {
  const ui = useUi();
  const [open, setOpen] = useState<number | null>(ui.meeting);
  const ref = useRef<HTMLUListElement>(null);
  useEffect(() => {
    if (ui.meeting == null) return;
    setOpen(ui.meeting); ui.openMeeting(null);
    requestAnimationFrame(() => { const el = ref.current && ref.current.querySelector('li.open'); if (el) el.scrollIntoView({ block: 'start' }); });
  }, [ui.meeting]);
  const ms = st.meetings || [];
  if (!ms.length) return <p className="empty">{st.agendaState === 'ok' ? 'No hay reuniones hoy en Outlook.' : st.agendaState === 'sin-cuenta' ? 'Outlook clásico no tiene una cuenta configurada.' : 'No se pudo leer Outlook.'}</p>;
  return (
    <>
      <ul className="md-meet" ref={ref}>
        {ms.map((m) => {
          const p = m.prep; const running = (p && p.status === 'running') || busy(st, `prep:${st.date}:${m.index}`);
          const auto = new Date(new Date(m.start).getTime() - 3600000);
          const past = Date.now() > Date.parse(m.end);
          const isOpen = open === m.index && !!p && p.status === 'ok';
          let state: JSX.Element;
          if (!m.preparable) state = <span className="pill faint">rutina</span>;
          else if (running) state = <span className="pill ink">Karen preparando…</span>;
          else if (p && p.status === 'ok') state = <span className="pill accent">preparada{p.auto ? ' sola' : ''}</span>;
          else if (p && p.status === 'error') state = <span className="pill danger">falló</span>;
          else if (p && p.status === 'skipped') state = <span className="pill faint">no se prepara</span>;
          else state = <span className="pill faint">{past ? 'sin preparar' : 'se prepara ' + clock(auto.toISOString())}</span>;
          return (
            <li key={m.index} className={isOpen ? 'open' : ''}>
              <div className="md-meet-row"><span className="mono">{hmIso(m.start)}–{hmIso(m.end)}</span><strong>{m.subject}</strong>{state}</div>
              {p && p.status === 'error' ? <p className="auto-err">{p.error || 'error'}</p> : null}
              {m.preparable ? (
                <div className="md-acts">
                  {p && p.status === 'ok' ? <button type="button" className="btn ghost" onClick={() => setOpen(isOpen ? null : m.index)}>{isOpen ? 'Ocultar' : 'Ver preparación'}</button> : null}
                  {!running && !past ? <button type="button" className={'btn ' + (p && p.status === 'ok' ? 'quiet' : 'ghost')} {...dis()} onClick={() => mydayStore.act('prep', { index: m.index }, ui.toast, 'Karen está preparando la reunión')}>{p && p.status === 'ok' ? 'Rehacer' : 'Preparar ahora'}</button> : null}
                  {!running && !past && !(p && p.status) ? <button type="button" className="btn quiet" {...dis()} onClick={() => mydayStore.act('prep/skip', { index: m.index, on: true }, ui.toast)}>No preparar</button> : null}
                  {p && p.status === 'skipped' ? <button type="button" className="btn quiet" {...dis()} onClick={() => mydayStore.act('prep/skip', { index: m.index, on: false }, ui.toast)}>Sí preparar</button> : null}
                  <button type="button" className="btn quiet" onClick={() => ui.openConsole('planner', `Ayúdame con la reunión de las ${hmIso(m.start)}: `)}>Hablar con Karen</button>
                </div>
              ) : null}
              {isOpen ? <div className="md-prep"><div dangerouslySetInnerHTML={{ __html: mdLite(p!.text || '') }} /><p className="note">{p!.auto ? 'Preparada automáticamente' : 'Preparada a pedido'} · {clock(p!.createdAt)}{p!.cost ? ` · ~US$${p!.cost} de cuota` : ''}</p></div> : null}
            </li>
          );
        })}
      </ul>
      <p className="note">Karen prepara sola cada reunión real (no el Daily, Parking Lot ni bloques de menos de 20 min) una hora antes: lee la invitación, tus avances y, si hay dudas concretas, Jira, Confluence o Figma.</p>
    </>
  );
}

function Hours({ st }: { st: MyDayState }) {
  const ui = useUi();
  const [editing, setEditing] = useState<string | null>(null);
  const [confirm, setConfirm] = useState(false);
  const [skipDate, setSkipDate] = useState('');
  if (weekend(st)) return <p className="p-empty">Es fin de semana: no se registran horas.</p>;
  const h = st.hours; const date = st.date;
  if (!h) return <p className="empty">{busy(st, 'hours:' + date) ? 'Calculando la propuesta…' : 'Sin propuesta todavía.'}</p>;
  const written = h.written; const skipped = st.skipped;
  const state = skipped ? ['Hoy no se registra', 'faint'] : written ? [`Ya está en Tempo${h.trigger === 'manual' ? ' (a mano)' : ''}`, 'ink'] : ['Se registra a las 17:00', 'accent'];
  const total = 8 * 60; const startMs = (hh: string) => { const [a, b] = hh.split(':').map(Number); return (a * 60 + b) - (9 * 60 + 30); };
  const bar = [...(h.existing || []).map((e) => ({ ...e, manual: true })), ...h.blocks.map((b) => ({ ...b, manual: false }))]
    .map((b) => ({ ...b, s: Math.max(0, startMs(b.start)), e: Math.min(total, startMs(b.start) + b.minutes) })).filter((b) => b.e > b.s);
  const next = (st.skippedDays || []).filter((x) => x !== date);
  const onEdit = async (e: FormEvent<HTMLFormElement>, b: HoursBlock) => {
    e.preventDefault(); const fd = new FormData(e.currentTarget);
    const r = await mydayStore.act('hours/edit', { id: b.id, key: String(fd.get('key') || '').toUpperCase().trim(), activity: fd.get('activity'), minutes: Number(fd.get('minutes')) }, ui.toast, 'Bloque actualizado');
    if (r) setEditing(null);
  };
  const onSkipDay = async (e: FormEvent) => { e.preventDefault(); if (/^\d{4}-\d{2}-\d{2}$/.test(skipDate)) await mydayStore.act('hours/skip', { date: skipDate, on: true }, ui.toast, `${skipDate}: sin registro de horas`); };
  return (
    <>
      <div className="md-hours-card">
        <div className="md-head"><strong>{fmtMin(h.totalMinutes || 0)} {written ? 'registradas' : 'propuestas'}</strong><span className={'pill ' + state[1]}>{state[0]}</span>
          {h.locked && !written ? <span className="pill faint">editada por ti</span> : null}</div>
        <p className="note">De 9:30 a 17:30. El daily y las reuniones van al ticket de reuniones; el resto se reparte según lo que trabajaste hoy.{written ? '' : ' Todavía no se escribe nada en Tempo.'}</p>
        <div className="md-bar" aria-hidden="true">
          {bar.map((b, i) => <i key={i} style={{ left: `${b.s / total * 100}%`, width: `${(b.e - b.s) / total * 100}%` }} className={b.manual ? 'man' : b.key === (st.rules && st.rules.dailyKey) ? 'fix' : ''} title={`${b.key} ${fmtMin(b.minutes)}`} />)}
        </div>
        <div className="md-ticks mono"><span>9:30</span><span>12:00</span><span>15:00</span><span>17:30</span></div>
      </div>
      {(h.notes || []).map((n, i) => <p key={i} className="note">{n}</p>)}
      {(h.errors || []).length ? <p className="auto-err">No se pudo escribir: {(h.errors || []).join(' · ')}</p> : null}
      <ul className="md-blocks">
        {(h.existing || []).map((e, i) => <li key={'m' + i} className="md-block man"><span className="mono">{e.start}</span><div><div className="md-block-top"><b className="mono">{e.key}</b><span className="faint">{e.auto ? '[auto]' : 'ya registrado por ti'}</span><span className="mono dur">{fmtMin(e.minutes)}</span></div></div><span /></li>)}
        {h.blocks.map((b) => editing === b.id && !written ? (
          <li key={b.id} className="md-block edit">
            <form onSubmit={(e) => onEdit(e, b)}>
              <span className="mono">{b.start}</span>
              <label className="sr-only" htmlFor="md-k">Ticket</label><input id="md-k" name="key" className="search" defaultValue={b.key} maxLength={12} pattern="(SED|SSM|SSU)-[0-9]{1,6}" />
              <label className="sr-only" htmlFor="md-a">Actividad</label><select id="md-a" name="activity" defaultValue={b.activity}>{ACTIVITIES.map((a) => <option key={a}>{a}</option>)}</select>
              <label className="sr-only" htmlFor="md-m">Duración</label><select id="md-m" name="minutes" defaultValue={b.minutes}>{Array.from({ length: 33 }, (_, i) => i * 15).map((m) => <option key={m} value={m}>{m ? fmtMin(m) : 'quitar'}</option>)}</select>
              <button type="submit" className="btn">Guardar</button><button type="button" className="btn quiet" onClick={() => setEditing(null)}>Cancelar</button>
            </form>
          </li>
        ) : (
          <li key={b.id} className="md-block"><span className="mono">{b.start}</span>
            <div><div className="md-block-top"><b className="mono">{b.key}</b><span className="faint">[{b.activity}]</span><span className="mono dur">{fmtMin(b.minutes)}</span></div>
              <span className="why">{b.summary || ''}{b.summary ? ' · ' : ''}{b.why || ''}{b.edited ? ' · editado' : ''}</span></div>
            {written ? <span className="pill faint">{b.worklogId ? 'en Tempo' : 'pendiente'}</span> : <button type="button" className="btn quiet" {...dis()} onClick={() => setEditing(b.id)}>Editar</button>}
          </li>
        ))}
      </ul>
      <div className="md-acts">
        {confirm ? (
          <><span className="ask">¿Escribir {fmtMin(h.blocks.reduce((s, b) => s + b.minutes, 0))} en Jira ahora?</span>
            <button type="button" className="btn" {...dis()} onClick={() => { setConfirm(false); mydayStore.act('hours/register', {}, ui.toast, 'Registrando en Jira…'); }}>Sí, registrar</button>
            <button type="button" className="btn quiet" onClick={() => setConfirm(false)}>No</button></>
        ) : <button type="button" className="btn" {...dis()} disabled={!canAct() || written || skipped || busy(st, 'register:' + date)} onClick={() => setConfirm(true)}>{busy(st, 'register:' + date) ? 'Registrando…' : 'Registrar ahora'}</button>}
        <button type="button" className="btn ghost" {...dis()} disabled={!canAct() || written} onClick={() => mydayStore.act('hours/skip', { on: !st.skipped }, ui.toast, st.skipped ? 'Hoy sí se registra' : 'Hoy no se registra')}>{skipped ? 'Sí registrar hoy' : 'Hoy no registrar'}</button>
        {written ? null : <button type="button" className="btn quiet" {...dis()} disabled={!canAct() || busy(st, 'hours:' + date)} onClick={() => { setEditing(null); mydayStore.act('hours/refresh', {}, ui.toast, 'Recalculando…'); }}>{h.locked ? 'Descartar ediciones' : 'Recalcular'}</button>}
      </div>
      <form className="md-skip" onSubmit={onSkipDay}><label htmlFor="md-skipdate">Otro día sin registro (vacaciones, permiso)</label>
        <div className="row"><input id="md-skipdate" type="date" className="search" min={st.today} value={skipDate} onChange={(e) => setSkipDate(e.target.value)} /><button type="submit" className="btn ghost" {...dis()}>Marcar</button></div>
        {next.length ? <p className="note">Sin registro: {next.map((x) => <button key={x} type="button" className="link" title="Quitar" onClick={() => mydayStore.act('hours/skip', { date: x, on: false }, ui.toast, 'Día quitado')}>{x} ✕</button>)}</p> : null}
      </form>
    </>
  );
}

function PastHours({ st }: { st: MyDayState }) {
  const hist = (st.hoursHistory || []).filter((x) => x.date !== st.date).slice(0, 8);
  return (
    <ul className="p-past">
      {hist.map((x) => (
        <li key={x.date}><span className="mono">{x.date.slice(5)}</span><span>{x.summaryText || (x.manualMinutes ? 'registrado por ti' : '—')}</span>
          <span className={'mono ' + (!x.written && !x.skipped && !x.before && !x.manualMinutes ? 'bad' : '')}>{x.skipped ? 'sin registro' : x.written ? '✓ ' + (x.trigger === 'manual' ? 'a mano' : 'automático') : x.before ? 'antes de Mi día' : x.manualMinutes ? 'a mano' : 'no registrado'}</span></li>
      ))}
    </ul>
  );
}

function History() {
  const ui = useUi();
  const md = useStore(mydayStore);
  const [query, setQuery] = useState('');
  const [openDay, setOpenDay] = useState<string | null>(null);
  const [editDay, setEditDay] = useState<string | null>(null);
  useEffect(() => { if (!md.dailies) mydayStore.loadDailies(); }, []);
  if (!md.dailies) return <p className="empty">Cargando…</p>;
  const q = query.trim().toLowerCase();
  const list = md.dailies.filter((d) => !q || d.text.toLowerCase().includes(q) || d.date.includes(q));
  const saveDay = async (e: FormEvent<HTMLFormElement>, date: string) => {
    e.preventDefault();
    const r = await mydayStore.act('daily/save', { date, text: new FormData(e.currentTarget).get('text') }, ui.toast, 'Daily guardado');
    if (r) { setEditDay(null); mydayStore.loadDailies(); }
  };
  return (
    <>
      <label className="sr-only" htmlFor="md-q">Buscar en dailies</label>
      <input id="md-q" className="search" type="search" placeholder="Buscar: SED-1601, Noemi, carga de cvs…" value={query} onChange={(e) => setQuery(e.target.value)} />
      <ul className="md-days">
        {list.length ? list.map((d) => {
          const open = openDay === d.date; const ed = editDay === d.date;
          return (
            <li key={d.date} className={open ? 'open' : ''}>
              <button type="button" className="md-day" aria-expanded={open} onClick={() => { setOpenDay(open ? null : d.date); setEditDay(null); }}><span className="mono">{d.label}</span><span className="first">{d.first.replace(/^buen d[ií]a team[,!]? ?/i, '')}</span><span className="faint mono">{d.origin || ''}</span></button>
              {open ? (ed ? (
                <form onSubmit={(e) => saveDay(e, d.date)}><textarea className="md-text" name="text" defaultValue={d.text} /><div className="md-acts"><button type="submit" className="btn" {...dis()}>Guardar</button><button type="button" className="btn quiet" onClick={() => setEditDay(null)}>Cancelar</button></div></form>
              ) : (
                <div className="md-day-body"><p>{d.text}</p><div className="md-acts"><button type="button" className="btn" onClick={() => copyText(d.text, ui.toast)}>Copiar</button><button type="button" className="btn ghost" {...dis()} onClick={() => setEditDay(d.date)}>Editar</button></div></div>
              )) : null}
            </li>
          );
        }) : <li className="empty">Sin resultados.</li>}
      </ul>
      <p className="note">Un archivo por día en tu equipo (%LOCALAPPDATA%\stratis-office\daily): el texto actual y el borrador original de Karen.</p>
    </>
  );
}
