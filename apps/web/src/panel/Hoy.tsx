// Hoy: what to do now (at most 3, most urgent first), today's daily, the agenda and what happened meanwhile.
import type { MyDayState, Summary } from '@office/core';
import { stratisManifest } from '@office/business-stratis';
import { workItems, type WorkAction } from '@office/business-stratis/web';
import { clock, copyText, hm, hmIso } from '../lib/util.ts';
import { summaryStore } from '../state/summary.ts';
import { consoleStore } from '../state/console.ts';
import { mydayStore } from '../state/myday.ts';
import { useStore, useUi, type ScopeMode } from '../app/context.tsx';
import { inScope } from '../app/scope.ts';
import { useActions } from './actions.ts';

type Tone = 'fail' | 'accent' | 'quiet';
export interface NextItem { tone: Tone; title: string; text: string; action: WorkAction | null; key?: string; chars: string }

const person = (id: string) => (stratisManifest.characters.find((c) => c.id === id) || { person: id }).person;

export function nextItems(d: Summary, scopeMode: ScopeMode, conv: typeof consoleStore, md: MyDayState | null): NextItem[] {
  const out: NextItem[] = [];
  const day = Date.now() - 24 * 3600000;
  for (const e of d.events.filter((x) => x.kind === 'note' && x.status === 'fail' && !x.key && Date.parse(x.ts) > day).slice(0, 1)) {
    out.push({ tone: 'fail', title: e.label, text: e.detail || 'Revisa la automatización en Equipo.', action: { label: 'Ver en Equipo', act: 'view', arg: 'equipo' }, chars: e.pipeline });
  }
  for (const t of conv.threads.filter((x) => x.status === 'waiting')) {
    out.push({ tone: 'accent', title: `${person(t.char)} te hizo una pregunta`, text: t.arg ? `Sobre: ${t.arg}` : 'Está esperando tu respuesta.', action: { label: 'Responder', act: 'console', arg: t.char }, chars: t.char });
  }
  const mine = workItems(d).filter((w) => w.group === 'tuyo' && (inScope(d, scopeMode, w) || w.fail || w.cur === 5))
    .sort((a, b) => a.prio - b.prio || String(b.ts).localeCompare(String(a.ts)));
  for (const w of mine) out.push({ tone: w.fail ? 'fail' : 'accent', title: w.title || '', text: `${w.summary ? `“${w.summary}”. ` : ''}${w.text}`, action: w.action, key: w.key, chars: w.chars });
  if (md && md.meetings) {
    for (const m of md.meetings) {
      const starts = Date.parse(m.start);
      if (m.prep && m.prep.status === 'ok' && starts > Date.now() && starts - Date.now() < 3 * 3600000) {
        out.push({ tone: 'quiet', title: `Tu reunión de las ${hm(new Date(starts))} ya está preparada`, text: `Karen preparó “${m.subject}”.`, action: { label: 'Ver preparación', act: 'meeting', arg: String(m.index) }, chars: 'planner' });
      }
    }
  }
  return out;
}

function greeting(): string {
  const h = new Date().getHours();
  return h < 12 ? 'Buenos días, Adrian' : h < 19 ? 'Buenas tardes, Adrian' : 'Buenas noches, Adrian';
}
function sprintDay(d: Summary | null): string {
  const sp = d && d.sprint && d.sprint.state === 'ok' ? d.sprint.current : null;
  if (!sp || !sp.start || !sp.end) return '';
  const name = (/Sprint\s*\d+/i.exec(sp.name || '') || [sp.name])[0];
  const workdays = (a: Date, b: Date) => { let n = 0; for (const x = new Date(a); x <= b; x.setDate(x.getDate() + 1)) if (x.getDay() % 6) n++; return n; };
  const a = new Date(sp.start); const b = new Date(sp.end); const now = new Date();
  return `${name}, día ${Math.min(workdays(a, now), workdays(a, b))} de ${workdays(a, b)}`;
}

export function Hoy() {
  const ui = useUi();
  const sum = useStore(summaryStore);
  const conv = useStore(consoleStore);
  const md = useStore(mydayStore);
  const run = useActions();
  const d = sum.data;
  const date = new Date().toLocaleDateString('es-MX', { weekday: 'long', day: 'numeric', month: 'long' });
  const sub = [date.charAt(0).toUpperCase() + date.slice(1), sprintDay(d)].filter(Boolean).join(' · ');
  const items = d ? nextItems(d, ui.scopeMode, conv, md.st) : [];
  const shown = items.slice(0, 3);
  const hl = (chars: string) => (ui.selected && chars.split(' ').includes(ui.selected) ? ' hl' : '');

  return (
    <>
      <div className="p-title"><h1 id="hoy-hello">{greeting()}</h1><p id="hoy-sub">{sub}</p></div>
      <section className="p-sec" aria-labelledby="h-next">
        <div className="p-sec-h"><h2 id="h-next">Lo siguiente para ti</h2><span id="next-hint">{items.length > 1 ? `${items.length} cosas, de la más urgente a la menos` : ''}</span></div>
        <div className="p-stack" id="next">
          {shown.length ? shown.map((it, i) => (
            <article key={i} className={'p-card' + hl(it.chars)} data-chars={it.chars}>
              <div className="p-card-h"><i className={'dot ' + it.tone} /><strong>{it.title}</strong></div>
              <p>{it.text}</p>
              <div className="p-card-a">
                {it.action ? <button type="button" className={'btn' + (it.tone === 'quiet' ? ' ghost' : '')} onClick={() => run(it.action!)}>{it.action.label}</button> : null}
                {it.key ? <span className="p-key">{it.key}</span> : null}
              </div>
            </article>
          )) : (
            <div className="p-empty">Nada urgente por ahora. Puedes revisar <button type="button" className="link" onClick={() => ui.showView('trabajo')}>Trabajo</button> o pedirle algo al <button type="button" className="link" onClick={() => ui.showView('equipo')}>Equipo</button>.</div>
          )}
          {items.length > 3 ? <button type="button" className="p-more-link" onClick={() => ui.showView('trabajo')}>Ver todo lo tuyo en Trabajo ({items.length}) →</button> : null}
        </div>
      </section>
      <HoyDaily />
      <HoyAgenda />
      <HoySince />
    </>
  );
}

function HoyDaily() {
  const ui = useUi();
  const md = useStore(mydayStore);
  const st = md.st;
  if (summaryStore.isMock() && !st) return <section className="p-sec" aria-labelledby="h-daily" id="hoy-daily-sec"><div className="p-sec-h"><h2 id="h-daily">Tu daily de hoy</h2><span id="hoy-daily-hint" /></div><div id="hoy-daily" /></section>;
  const d = st && st.daily; const gen = !!(st && st.busy.includes('daily:' + st.date));
  const hint = d ? (d.origin === 'editado' ? 'editado por ti' : d.generatedAt ? `lo escribió Karen a las ${clock(d.generatedAt)}` : '') : '';
  return (
    <section className="p-sec" aria-labelledby="h-daily" id="hoy-daily-sec">
      <div className="p-sec-h"><h2 id="h-daily">Tu daily de hoy</h2><span id="hoy-daily-hint">{hint}</span></div>
      <div id="hoy-daily">
        {!st ? <p className="p-empty">{md.error || 'Cargando…'}</p>
          : d ? (
            <div className="p-daily">
              <p>{d.text.split(/\n\s*\n/)[0].slice(0, 260)}{d.text.length > 260 ? '…' : ''}</p>
              <div className="p-card-a">
                <button type="button" className="btn" onClick={() => copyText(d.text, ui.toast)}>Copiar</button>
                <button type="button" className="btn ghost" onClick={() => ui.showView('midia')}>Leer y editar</button>
              </div>
            </div>
          ) : <p className="p-empty">{gen ? 'Karen está escribiendo tu daily…' : st.today === st.date && new Date().getHours() < 8 ? 'Karen lo escribe a las 8:00.' : 'Todavía no hay daily de hoy.'}</p>}
      </div>
    </section>
  );
}

function HoyAgenda() {
  const md = useStore(mydayStore);
  const st = md.st;
  const ms = st ? st.meetings || [] : [];
  return (
    <section className="p-sec" aria-labelledby="h-agenda">
      <h2 className="p-h2" id="h-agenda">Tu agenda</h2>
      <div id="hoy-agenda">
        {!st ? null : ms.length ? (
          <ul className="p-agenda">
            {ms.map((m) => <li key={m.index} className={m.preparable ? '' : 'routine'}><span className="mono">{hmIso(m.start)}</span><span>{m.subject}{m.prep && m.prep.status === 'ok' ? <> <em>· preparada</em></> : null}</span></li>)}
          </ul>
        ) : <p className="p-empty">{st.agendaState === 'ok' ? 'Sin reuniones hoy.' : st.agendaState === 'sin-cuenta' ? 'Outlook clásico no tiene una cuenta configurada.' : 'No se pudo leer Outlook.'}</p>}
      </div>
    </section>
  );
}

function HoySince() {
  const md = useStore(mydayStore);
  const st = md.st;
  const b = st && st.briefing; const since = b && st && b.date === st.today ? b.since || [] : [];
  // One line per ticket: its latest news (the list is in time order).
  const last = new Map<string, (typeof since)[number]>(); for (const x of since) { last.delete(x.key); last.set(x.key, x); }
  const lines = [...last.values()].reverse();
  return (
    <section className="p-sec" aria-labelledby="h-since" id="hoy-since-sec" hidden={!since.length}>
      <h2 className="p-h2" id="h-since">Mientras no estabas</h2>
      <ul className="p-since" id="hoy-since">
        {lines.slice(0, 5).map((x) => <li key={x.key} className={x.kind === 'fail' ? 'fail' : x.kind === 'ok' ? 'ok' : ''}><span><b>{x.key}</b> {x.text}</span></li>)}
        {lines.length > 5 ? <li className="more"><span>y {lines.length - 5} más</span></li> : null}
      </ul>
    </section>
  );
}
