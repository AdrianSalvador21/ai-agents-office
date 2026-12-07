// Equipo: who works on their own (with an on/off switch), what you can ask for and to whom, recent conversations and
// what the team did today and yesterday.
import { useEffect, useState } from 'react';
import type { Summary } from '@office/core';
import { stratisManifest } from '@office/business-stratis';
import { ASK_ORDER } from '@office/business-stratis/web';
import { fmtNext, fmtTime, hasToken, post, relMin } from '../lib/util.ts';
import { summaryStore, mock } from '../state/summary.ts';
import { consoleStore } from '../state/console.ts';
import { mydayStore } from '../state/myday.ts';
import { useStore, useUi } from '../app/context.tsx';

const NO_TOKEN = 'Abre la URL con el token que imprime el servidor (…/?k=…) para usar este interruptor.';
const STATUS_TONE: Record<string, string> = { thinking: 'ink', waiting: 'solid', done: '', error: 'danger', cancelled: 'faint' };
const STATUS_SHORT: Record<string, string> = { thinking: 'trabajando', waiting: 'tu turno', done: 'listo', error: 'falló', cancelled: 'cancelado' };
const roleOf = (id: string) => stratisManifest.characters.find((c) => c.id === id);

type Target = 'triage' | 'autoimpl' | 'myday';

export function Equipo() {
  const ui = useUi();
  const sum = useStore(summaryStore);
  const conv = useStore(consoleStore);
  const md = useStore(mydayStore);
  const [ask, setAsk] = useState<{ target: Target; until: number } | null>(null);
  const [busy, setBusy] = useState<Target | null>(null);
  const [errors, setErrors] = useState<Partial<Record<Target, string>>>({});
  useEffect(() => { if (!ask) return; const t = setTimeout(() => setAsk(null), Math.max(0, ask.until - Date.now()) + 100); return () => clearTimeout(t); }, [ask]);

  const d = sum.data;
  const a = d && d.automation; const st = md.st;
  const tr = a ? a.triage : null; const ai = a ? a.autoimpl : null;
  const triOn = !!tr && tr.state !== 'Disabled' && tr.state !== 'sin registrar';
  const sch = (tr && tr.schedule) || ({} as Partial<NonNullable<typeof tr>['schedule']>);
  const rows: { id: Target; who: string; does: string; tech: string; on: boolean; missing?: boolean; sub: string }[] = [
    { id: 'triage', who: 'Nora', does: 'investiga los tickets nuevos', tech: 'tarea \\Stratis\\Stratis Triage · /stratis-triage', on: triOn, missing: !!tr && tr.state === 'sin registrar',
      sub: tr ? (triOn ? `Solo tickets que tocan un frontend. Cada ${sch.intervalMin || 10} min, de ${sch.startHour ?? 8} a ${sch.endHour ?? 18} h. Próxima ronda: ${fmtNext(tr.next)}.` : tr.state === 'sin registrar' ? 'No está programada en esta PC.' : 'En pausa: no revisa tickets nuevos.') : 'Sin datos.' },
    { id: 'autoimpl', who: 'Bruno', does: 'programa solo los tickets chicos', tech: 'Invoke-AutoImpl.ps1 · stratis-autoimpl', on: !!(ai && ai.enabled),
      sub: ai && ai.enabled ? (triOn ? 'Fixes y tickets pequeños, después de cada ronda de Nora. Deja la rama lista; tú abres el PR.' : 'Activo, pero solo trabaja cuando Nora está activa.') : 'En pausa: no programa nada solo.' },
    { id: 'myday', who: 'Karen', does: 'organiza tu día', tech: 'tarea \\Stratis\\Mi dia · myday/cli.ts tick', on: !!(st && !st.paused), missing: !!st && st.task && st.task.state === 'sin registrar',
      sub: st ? (st.paused ? 'En pausa: no escribe el daily ni registra horas sola.' : 'Daily a las 8:00, reuniones 1 h antes y horas en Tempo a las 17:00.') : 'Cargando…' },
  ];

  async function doAutomation(target: Target, action: 'pause' | 'resume') {
    setAsk(null); setBusy(target); setErrors((e) => ({ ...e, [target]: undefined }));
    try {
      if (target === 'myday') await mydayStore.setPaused(action === 'pause');
      else if (summaryStore.isMock()) { mock.setAutomation(target, action); mock.refresh(); }
      else { const r = await post<{ automation?: Summary['automation'] }>('api/automation', { target, action }); if (r.automation) summaryStore.setAutomationLocal(r.automation); }
      const name = target === 'triage' ? 'Nora' : target === 'autoimpl' ? 'Bruno' : 'Karen';
      ui.toast(action === 'pause' ? `${name} está en pausa` : `${name} está activa de nuevo`);
    } catch (e) { setErrors((x) => ({ ...x, [target]: 'No se pudo aplicar: ' + (e as Error).message })); }
    setBusy(null);
  }
  const hl = (chars: string) => (ui.selected && chars.split(' ').includes(ui.selected) ? ' hl' : '');

  // What the team did (no session start/stop noise), last two days.
  const since = Date.now() - 2 * 24 * 3600000;
  const who = (e: { pipeline: string; label: string }) => (e.pipeline === 'triage' ? 'Nora' : e.pipeline === 'autoimpl' ? 'Bruno' : /investigator/.test(e.label) ? 'Iris' : /reviewer/.test(e.label) ? 'Rafa' : '');
  const feed = d ? d.events.filter((e) => Date.parse(e.ts) > since && !(e.pipeline === 'sesiones' && /^Sesión|en curso$/.test(e.label))).slice(0, 25) : [];
  const recent = conv.threads.filter((t) => t.status !== 'cancelled' || Date.now() - Date.parse(t.updated) < 3600000).slice(0, 12);

  return (
    <>
      <div className="p-title"><h1>Equipo</h1><p>Unos trabajan solos todo el día; a otros les pides algo cuando lo necesitas.</p></div>
      <section className="p-sec" aria-labelledby="h-solos">
        <h2 className="p-h2" id="h-solos">Trabajan solos</h2>
        <div className="p-list" id="team-auto">
          {rows.map((r) => {
            const asking = ask && ask.target === r.id && ask.until > Date.now();
            return (
              <div key={r.id} className={'p-row' + hl(r.id === 'myday' ? 'planner' : r.id)} data-chars={r.id === 'myday' ? 'planner' : r.id}>
                <div><strong>{r.who} · {r.does}</strong><span>{r.sub}</span><code className="p-tech">{r.tech}</code>{errors[r.id] ? <span className="p-err">{errors[r.id]}</span> : null}</div>
                {busy === r.id ? <span className="p-note">Aplicando…</span>
                  : asking ? <span className="p-ask">{r.on ? `¿Pausar a ${r.who}?` : `¿Activar a ${r.who}?`}<button type="button" className="btn" onClick={() => doAutomation(r.id, r.on ? 'pause' : 'resume')}>Sí</button><button type="button" className="btn ghost" onClick={() => setAsk(null)}>No</button></span>
                    : r.missing ? <span className="p-note">sin programar</span>
                      : <button type="button" className="p-switch" role="switch" aria-checked={r.on} aria-label={`${r.who} ${r.on ? 'activa' : 'en pausa'}`} disabled={!hasToken()} title={hasToken() ? undefined : NO_TOKEN} onClick={() => setAsk({ target: r.id, until: Date.now() + 6000 })}><span /></button>}
              </div>
            );
          })}
        </div>
      </section>
      <section className="p-sec" aria-labelledby="h-ask">
        <h2 className="p-h2" id="h-ask">Les pides algo</h2>
        <div className="p-list" id="team-ask">
          {ASK_ORDER.map((id) => {
            const r = roleOf(id); if (!r || !r.ask) return null;
            const t = conv.threads.filter((x) => x.char === id).sort((x, y) => String(y.updated).localeCompare(String(x.updated)))[0];
            // A small technical hint: the skill it runs (Karen is not a skill: claude -p with read-only tools).
            const tech = r.skill === 'karen' ? 'claude -p · solo lectura (sin skill)' : `/${r.skill}`;
            return (
              <button key={id} type="button" className={'p-row ask' + hl(id)} data-chars={id} title={`Ejecuta ${tech}`} onClick={() => ui.openConsole(id)}>
                <span className="p-ask-t"><span>{r.ask}</span><code>{tech}</code></span>
                {t && t.status === 'waiting' ? <span className="p-pill accent">te pregunta algo</span> : t && t.status === 'thinking' ? <span className="p-pill">trabajando</span> : null}
                <span className="p-who">{r.person}</span>
              </button>
            );
          })}
        </div>
        <p className="p-note">Iris y Rafa ayudan por dentro (investigan y revisan los planes); no se les habla directo.</p>
      </section>
      <section className="p-sec" aria-labelledby="h-threads">
        <h2 className="p-h2" id="h-threads">Conversaciones recientes</h2>
        <ul className="threads" id="threads">
          {recent.length ? recent.map((t) => {
            const r = roleOf(t.char);
            return (
              <li key={t.id}>
                <button type="button" className={'thr' + (conv.byChar[conv.current || ''] === t.id && conv.current === t.char ? ' on' : '')} onClick={() => { conv.openThread(t.char, t.id); ui.openConsole(t.char); }}>
                  <span className="thr-name">{r ? r.person : t.char} · {r ? r.ask || r.does || '' : ''}</span>
                  <span className="thr-arg">{t.arg || ''} · {relMin(t.updated)}</span>
                  <span className={'pill ' + (STATUS_TONE[t.status] || '')}>{STATUS_SHORT[t.status] || t.status}</span>
                </button>
              </li>
            );
          }) : <li className="empty">Aún no hay conversaciones. Pídele algo a alguien de la lista de arriba.</li>}
        </ul>
      </section>
      <section className="p-sec">
        <details className="p-details" id="feed-details">
          <summary>Lo que hizo el equipo hoy y ayer</summary>
          <ul className="p-feed" id="feed">
            {feed.length ? feed.map((e, i) => <li key={i} className={e.status === 'fail' ? 'fail' : ''}><time>{fmtTime(e.ts)}</time><span><b>{who(e)}</b> {e.label.replace(/^Subagente stratis-\w+ /, '')}{e.key ? ` · ${e.key}` : ''}</span></li>)
              : <li className="p-empty">Sin actividad en los últimos dos días.</li>}
          </ul>
        </details>
      </section>
    </>
  );
}
