// The one-line system status at the bottom of the panel; "Detalles" opens the technical facts.
import { fmtNext, fmtTime, plural } from '../lib/util.ts';
import { summaryStore } from '../state/summary.ts';
import { useStore } from '../app/context.tsx';

export function StatusLine() {
  const sum = useStore(summaryStore);
  const data = sum.data;
  let tone = 'ok'; let text = 'Conectando…';
  const rows: [string, string][] = [];
  if (data) {
    const tr = data.automation && data.automation.triage;
    text = 'Todo en orden';
    if (sum.isMock()) { tone = 'warn'; text = 'Datos de ejemplo (sin servidor)'; }
    else if (sum.stale) { tone = 'fail'; text = 'Sin conexión con el servidor'; }
    else if (data.jira && data.jira.state !== 'ok') { tone = 'fail'; text = 'Jira sin conexión'; }
    else if (tr && tr.state === 'Disabled') { tone = 'warn'; text = 'Nora está en pausa'; }
    else if (data.cycleRunning) text = 'Nora está revisando Jira ahora';
    else if (tr && tr.next) text = `Todo en orden · Nora revisa tickets ${fmtNext(tr.next)}`;
    const sp = data.sprint;
    const alive = data.live ? (data.live.sessions || []).filter((x) => x.alive).length : 0;
    const today = new Date(); const ymd = `${today.getFullYear()}-${String(today.getMonth() + 1).padStart(2, '0')}-${String(today.getDate()).padStart(2, '0')}`;
    const used = data.daily && data.daily.date === ymd ? data.daily.count || 0 : 0;
    rows.push(
      ['Jira', data.jira && data.jira.state === 'ok' ? `conectado · ${fmtTime(data.jira.at)}` : `sin conexión (${data.jira ? data.jira.reason || 'sin datos' : '—'})`],
      ['Sprint', sp && sp.state === 'ok' && sp.current ? sp.current.name : 'sin datos'],
      ['Sesiones de Claude', plural(alive, 'activa', 'activas')],
      ['Tickets automáticos hoy', data.automation ? `${used} de ${data.automation.dailyCap}` : '—'],
      ['Actualizado', fmtTime(data.generatedAt)],
    );
  }
  return (
    <details className="p-status">
      <summary><i id="status-dot" className={tone} /><span id="status-text">{text}</span><span className="p-more">Detalles</span></summary>
      <dl id="status-list">{rows.map(([k, v]) => [<dt key={k + 't'}>{k}</dt>, <dd key={k + 'd'}>{v}</dd>])}</dl>
    </details>
  );
}
