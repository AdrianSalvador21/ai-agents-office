// Plan usage (the real 5-hour and weekly windows from Claude Code), this machine and the team: each person with their
// own plan on their own machine, synced through the team's Firebase project once it is configured.
import { useStore } from '../app/context.tsx';
import { hasToken, post, rel } from '../lib/util.ts';
import { toast, v2Store } from './state.ts';

const pct = (n: number | null) => (n == null ? '—' : Math.round(n * 100) + '%');

function Team() {
  useStore(v2Store);
  const t = v2Store.data ? v2Store.data.team : null;
  const call = async (route: string, ok?: string) => {
    try {
      const r = await post<{ url?: string }>(`api/v2/team/${route}`, {});
      if (r.url) window.open(r.url, '_blank', 'noopener');
      if (ok) toast.show(ok);
    } catch (e) { toast.show((e as Error).message); }
  };
  if (!t || !t.configured) {
    return (
      <div className="box" style={{ padding: '16px 20px', display: 'flex', flexDirection: 'column', gap: 8 }}>
        <span>El equipo se conecta con un proyecto de Firebase (plan gratuito) y tu cuenta de Gmail.</span>
        <span className="meta">Falta la sección <span className="mono">team</span> en <span className="mono">office.config.json</span>. Los pasos están en <span className="mono">docs/rediseno/firebase-setup.md</span>. Mientras, todo sigue funcionando en tu máquina.</span>
      </div>
    );
  }
  if (!t.signedIn) {
    return (
      <div className="box" style={{ padding: '16px 20px', display: 'flex', gap: 12, alignItems: 'center', flexWrap: 'wrap' }}>
        <span style={{ flexGrow: 1 }}>Conecta esta máquina con tu cuenta de Google para ver al equipo y compartir tus corridas y sesiones.</span>
        <button type="button" className="btn pri" disabled={!hasToken()} onClick={() => call('login')}>Conectar con Google</button>
      </div>
    );
  }
  return (
    <div style={{ display: 'flex', flexDirection: 'column', gap: 10 }}>
      <div style={{ display: 'flex', gap: 10, alignItems: 'center', flexWrap: 'wrap' }}>
        <span className="meta" style={{ flexGrow: 1 }}>Conectada como <span className="mono">{t.signedIn}</span>{t.lastSync ? ` · sincronizado ${rel(t.lastSync)}` : ''}{t.error ? ` · error: ${t.error}` : ''}</span>
        <button type="button" className="btn" disabled={!hasToken()} onClick={() => call('sync', 'Sincronizado')}>Sincronizar ahora</button>
        <button type="button" className="btn" disabled={!hasToken()} onClick={() => call('logout', 'Desconectada')}>Desconectar</button>
      </div>
      <div className="box" style={{ overflowX: 'auto' }}>
        <table className="f-table">
          <thead><tr><th>Persona</th><th>Máquina</th><th>Claude</th><th>5 h</th><th>Semana</th><th>Corridas activas</th><th>Visto</th></tr></thead>
          <tbody>{t.members.map((m) => (
            <tr key={m.email}>
              <td>{m.email}</td><td className="mono">{m.machine}</td><td>{m.auth === 'apiKey' ? 'API key' : 'Su plan'}</td>
              <td className="mono">{pct(m.fiveHour)}</td><td className="mono">{pct(m.sevenDay)}</td><td className="mono">{m.activeRuns}</td><td className="meta">{rel(m.updatedAt)}</td>
            </tr>
          ))}</tbody>
        </table>
      </div>
    </div>
  );
}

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
        <Team />
      </section>
    </div>
  );
}
