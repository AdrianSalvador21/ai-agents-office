// Plan usage (the real 5-hour and weekly windows from Claude Code) and this machine. The team arrives in F7.
import { useStore } from '../app/context.tsx';
import { hasToken, rel } from '../lib/util.ts';
import { toast, v2Store } from './state.ts';

function Meter({ label, pct, resetsAt }: { label: string; pct: number | null; resetsAt: string | null }) {
  const p = pct == null ? null : Math.round(pct * 100);
  const cls = p == null ? '' : p >= 95 ? ' full' : p >= 80 ? ' hot' : '';
  return (
    <div className="meter-row">
      <span>{label}</span>
      <div className={'meter' + cls} role="meter" aria-label={label} aria-valuemin={0} aria-valuemax={100} aria-valuenow={p ?? undefined}>
        <span style={{ width: (p ?? 0) + '%' }} />
      </div>
      <span className="mono" style={{ textAlign: 'right' }}>{p == null ? '—' : p + '%'}</span>
      {resetsAt && <span className="meta" style={{ gridColumn: '2 / -1', marginTop: -10 }}>se reinicia {new Date(resetsAt).toLocaleString('es-MX', { weekday: 'short', hour: '2-digit', minute: '2-digit' })}</span>}
    </div>
  );
}

export function Uso() {
  useStore(v2Store);
  const v = v2Store.data;
  const u = v ? v.usage : null;
  const refresh = async () => {
    try { await v2Store.probe(); toast.show('Uso actualizado'); } catch (e) { toast.show((e as Error).message); }
  };
  return (
    <div className="page">
      <header className="page-head"><h1>Uso y equipo</h1></header>

      <section className="box" style={{ padding: '18px 20px', display: 'flex', flexDirection: 'column', gap: 16 }}>
        <div style={{ display: 'flex', alignItems: 'baseline', gap: 10, flexWrap: 'wrap' }}>
          <h2 style={{ margin: 0, fontSize: 15, fontWeight: 600, flexGrow: 1 }}>Tu plan de Claude</h2>
          <span className="meta">{u ? `leído ${rel(u.ts)} · ${u.source}` : 'todavía sin lectura'}</span>
          <button type="button" className="btn" onClick={refresh} disabled={v2Store.probing || !hasToken()}
            title={hasToken() ? 'Hace una consulta mínima con haiku' : 'Abre la URL con el token que imprimió el servidor'}>
            {v2Store.probing ? 'Consultando…' : 'Actualizar'}
          </button>
        </div>
        <div className="meters">
          <Meter label="Ventana de 5 h" pct={u?.fiveHour?.pct ?? null} resetsAt={u?.fiveHour?.resetsAt ?? null} />
          <Meter label="Semana" pct={u?.sevenDay?.pct ?? null} resetsAt={u?.sevenDay?.resetsAt ?? null} />
        </div>
        <p className="meta" style={{ margin: 0 }}>
          Lo reporta Claude Code en cada conversación de la Consola. Las corridas automáticas esperan cuando la ventana de 5 h pasa del 80%.
        </p>
      </section>

      <section className="box" style={{ padding: '16px 20px 8px' }}>
        <h2 style={{ margin: '0 0 8px', fontSize: 15, fontWeight: 600 }}>Esta máquina</h2>
        <div className="kv"><span>Nombre</span><span className="mono">{v ? v.machine.name : '—'}</span></div>
        <div className="kv"><span>Conexión</span><span>{v2Store.connected ? 'en vivo' : 'sin conexión con el runner'}</span></div>
        <div className="kv"><span>Claude Code</span><span className="mono">{v?.machine.claudeVersion || '—'}</span></div>
        <div className="kv"><span>Cómo usa Claude</span><span>{v?.machine.auth === 'apiKey' ? 'API key' : v?.machine.auth === 'plan' ? 'Tu plan (sesión de Claude Code)' : 'Se sabrá en la primera conversación'}</span></div>
        <div className="kv"><span>Corridas a la vez</span><span>{v ? v.machine.maxConcurrent : '—'}</span></div>
      </section>

      <section style={{ display: 'flex', flexDirection: 'column', gap: 10 }}>
        <h2 className="cap">Equipo</h2>
        <div className="box empty">Llega en la fase de equipo (F7): cada quien con su plan y su máquina.</div>
      </section>
    </div>
  );
}
