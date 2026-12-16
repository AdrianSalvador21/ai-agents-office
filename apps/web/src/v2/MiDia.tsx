// Mi día in v2: the daily draft (edit, save, ask for another), what you did the previous workday (sessions and flow
// runs), today's meetings with their preparation, and today's hours. Same /api/myday as the office.
import { useEffect, useState } from 'react';
import { useStore } from '../app/context.tsx';
import { mydayStore } from '../state/myday.ts';
import { copyText, fmtMin, hasToken, md } from '../lib/util.ts';
import { href } from './router.ts';
import { toast } from './state.ts';

interface Activity { date: string; sessions: { id: string; title: string; key: string | null; mode: string; source: string }[]; runs: { id: string; key: string; title: string; state: string; step: string | null }[] }

const ymd = (d: Date) => `${d.getFullYear()}-${String(d.getMonth() + 1).padStart(2, '0')}-${String(d.getDate()).padStart(2, '0')}`;
function prevWorkday(date: string): string {
  const d = new Date(date + 'T12:00:00');
  do { d.setDate(d.getDate() - 1); } while (d.getDay() === 0 || d.getDay() === 6);
  return ymd(d);
}
const t = (m: string) => toast.show(m);

export function MiDia() {
  useStore(mydayStore);
  useEffect(() => { mydayStore.start(); void mydayStore.load(); }, []);
  const st = mydayStore.st;
  const [text, setText] = useState<string | null>(null);
  const [act, setAct] = useState<Activity | null>(null);
  const prev = st ? prevWorkday(st.date) : null;
  useEffect(() => {
    if (!prev) return;
    fetch(`api/v2/activity?date=${prev}`, { cache: 'no-store' }).then((r) => r.json()).then(setAct).catch(() => setAct(null));
  }, [prev]);
  useEffect(() => { setText(null); }, [st?.daily?.savedAt, st?.daily?.generatedAt]);

  if (mydayStore.error) return <div className="page"><div className="box empty">{mydayStore.error}</div></div>;
  if (!st) return <div className="page"><p className="meta">Cargando…</p></div>;
  const daily = st.daily;
  const draft = text ?? (daily ? daily.text : '');
  const busy = (k: string) => st.busy.some((b) => b.startsWith(k));
  const hours = st.hours;

  return (
    <div className="page">
      <header className="page-head">
        <h1>Mi día · {st.label}</h1>
        <button type="button" className="btn" disabled={!hasToken()} onClick={() => mydayStore.setPaused(!st.paused)}>{st.paused ? 'Reanudar Mi día' : 'Pausar Mi día'}</button>
      </header>
      {st.paused && <div className="notice">Mi día está en pausa: no escribe el daily, no prepara reuniones ni registra horas.</div>}

      <div style={{ display: 'flex', flexWrap: 'wrap', gap: 22, alignItems: 'flex-start' }}>
        <section className="box" style={{ flex: '3 1 520px', minWidth: 0, padding: '18px 20px', display: 'flex', flexDirection: 'column', gap: 12 }}>
          <div style={{ display: 'flex', alignItems: 'center', gap: 10, flexWrap: 'wrap' }}>
            <h2 style={{ margin: 0, fontSize: 16, fontWeight: 600, flexGrow: 1 }}>Daily</h2>
            <span className="meta">{busy('daily') ? 'escribiendo un borrador…' : daily ? (daily.origin === 'editado' ? 'editado por ti' : daily.origin === 'generado' ? 'borrador' : daily.origin || '') : 'sin borrador todavía'}</span>
          </div>
          <label className="sr-only" htmlFor="daily">Texto del daily</label>
          <textarea id="daily" className="input r-text" style={{ minHeight: 220, font: '14px/1.6 Inter, sans-serif' }} value={draft} onChange={(e) => setText(e.target.value)} placeholder="El borrador aparece a las 8:00, o pídelo ahora." />
          {daily && daily.sources.length > 0 && (
            <div style={{ display: 'flex', gap: 6, flexWrap: 'wrap' }}>{daily.sources.map((s, i) => <span key={i} className="tag" title={s.text}>{s.src}</span>)}</div>
          )}
          <div className="item-actions">
            <button type="button" className="btn pri" disabled={!hasToken() || !draft.trim() || text === null} onClick={() => mydayStore.act('daily/save', { text: draft }, t, 'Daily guardado')}>Guardar</button>
            <button type="button" className="btn" disabled={!draft.trim()} onClick={() => copyText(draft, t)}>Copiar</button>
            <button type="button" className="btn" disabled={!hasToken() || busy('daily')} onClick={() => mydayStore.act('daily/regenerate', {}, t, 'Pidiendo otro borrador…')}>Pedir otro borrador</button>
          </div>
        </section>

        <div style={{ flex: '2 1 360px', minWidth: 0, display: 'flex', flexDirection: 'column', gap: 22 }}>
          <section className="box" style={{ padding: '16px 18px', display: 'flex', flexDirection: 'column', gap: 10 }}>
            <h2 style={{ margin: 0, fontSize: 15, fontWeight: 600 }}>Lo de ayer{prev ? ` · ${prev}` : ''}</h2>
            {!act && <span className="meta">Cargando…</span>}
            {act && !act.sessions.length && !act.runs.length && <span className="meta">Sin sesiones ni corridas ese día.</span>}
            {act && act.sessions.slice(0, 12).map((s) => (
              <a key={s.id} href={href('sesiones', { id: s.id })} style={{ display: 'flex', gap: 8, fontSize: 13 }}>
                <span className="mono meta" style={{ minWidth: 70 }}>{s.key || s.mode}</span><span>{s.title}</span>
              </a>
            ))}
            {act && act.runs.map((r) => (
              <a key={r.id} href={href('corridas', { id: r.id })} style={{ display: 'flex', gap: 8, fontSize: 13 }}>
                <span className="mono meta" style={{ minWidth: 70 }}>{r.key}</span><span>Corrida {r.state}{r.step ? ` en ${r.step}` : ''}</span>
              </a>
            ))}
            <span className="meta">El borrador del daily también usa esto, junto con tus commits y tickets.</span>
          </section>

          <section className="box" style={{ padding: '16px 18px', display: 'flex', flexDirection: 'column', gap: 8 }}>
            <h2 style={{ margin: 0, fontSize: 15, fontWeight: 600 }}>Agenda de hoy</h2>
            {!st.meetings.length && <span className="meta">{st.agendaState === 'ok' ? 'Sin reuniones.' : 'No se pudo leer la agenda de Outlook.'}</span>}
            {st.meetings.map((m) => (
              <details key={m.index} className="r-row" style={{ gridTemplateColumns: '1fr', display: 'block' }}>
                <summary style={{ display: 'flex', gap: 10, alignItems: 'center', cursor: 'pointer' }}>
                  <span className="mono meta">{m.start.slice(11, 16)}</span>
                  <span style={{ flexGrow: 1 }}>{m.subject}</span>
                  <span className="meta">{m.prep ? (m.prep.status === 'ok' ? 'preparada' : m.prep.status === 'running' ? 'preparando…' : m.prep.status === 'skipped' ? 'sin preparar' : 'falló') : m.preparable ? 'se prepara 1 h antes' : '—'}</span>
                </summary>
                {m.prep && m.prep.text && <div className="md" style={{ marginTop: 8 }} dangerouslySetInnerHTML={{ __html: md(m.prep.text) }} />}
                {m.preparable && !m.prep && <button type="button" className="btn sm" style={{ marginTop: 8 }} disabled={!hasToken()} onClick={() => mydayStore.act('prep', { index: m.index }, t, 'Preparando…')}>Preparar ahora</button>}
              </details>
            ))}
          </section>

          <section className="box" style={{ padding: '16px 18px', display: 'flex', flexDirection: 'column', gap: 8 }}>
            <div style={{ display: 'flex', alignItems: 'center', gap: 10 }}>
              <h2 style={{ margin: 0, fontSize: 15, fontWeight: 600, flexGrow: 1 }}>Horas de hoy</h2>
              <span className="mono">{hours ? fmtMin(hours.totalMinutes) : '—'}</span>
            </div>
            {hours && hours.blocks.map((b) => (
              <div key={b.id} className="r-row" style={{ gridTemplateColumns: '86px minmax(0,1fr) 60px' }}>
                <span className="mono meta">{b.key}</span><span>{b.summary || b.activity}</span><span className="mono" style={{ textAlign: 'right' }}>{fmtMin(b.minutes)}</span>
              </div>
            ))}
            {!hours && <span className="meta">La propuesta aparece durante el día.</span>}
            <span className="meta">{hours && hours.written ? 'Ya se registraron en Jira (Tempo las toma).' : st.skipped ? 'Hoy no se registran.' : `Se registran solas a las ${st.rules.end}. Si las editas en la oficina, se respeta tu versión.`}</span>
            <div className="item-actions">
              <button type="button" className="btn" disabled={!hasToken() || !!(hours && hours.written)} onClick={() => mydayStore.act('hours/skip', { on: !st.skipped }, t, st.skipped ? 'Se registrarán' : 'Hoy no se registran')}>{st.skipped ? 'Sí registrar hoy' : 'Hoy no registrar'}</button>
              <a className="btn" href="?oficina">Editar bloques en la oficina</a>
            </div>
          </section>
        </div>
      </div>
    </div>
  );
}
