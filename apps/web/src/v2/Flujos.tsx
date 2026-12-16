// Flows: model, effort and turns per step of each route, and the automation (on/off, hours, usage threshold, API key).
import { useEffect, useState } from 'react';
import type { Effort, FlowConfig, ModelId, RouteId, StepId } from '@office/core';
import { ROUTES } from '@office/core';
import { hasToken } from '../lib/util.ts';
import { loadFlows, saveFlows, tickAutomation } from './runs.ts';
import { toast } from './state.ts';

const WHAT: Record<StepId, string> = {
  enrich: 'Lee el ticket, el padre y las subtareas hermanas; busca en el repo, el contexto y los specs.',
  plan: 'Plan, criterios ejecutables y subtareas. En una corrida manual espera tu aprobación.',
  critico: 'Plan corto y su revisión: si no cabe en la ruta rápida, pasa a la completa.',
  implement: 'Un agente por subtarea, en el worktree de la rama del ticket; un commit por subtarea.',
  integrador: 'El sistema corre tests, lint y build; el agente repara (2 rondas como máximo).',
  'code-review': 'Dos revisores (seguridad y calidad), solo lectura, máximo 5 hallazgos cada uno.',
  qa: 'El sistema corre los criterios con comando; los demás los verificas tú.',
  release: 'Escribe el texto del PR. La rama se sube solo cuando tú lo pides.',
};
const MODELS: ModelId[] = ['haiku', 'sonnet', 'opus'];
const EFFORTS: Effort[] = ['low', 'medium', 'high', 'xhigh', 'max'];

export function Flujos() {
  const [cfg, setCfg] = useState<FlowConfig | null>(null);
  const [route, setRoute] = useState<RouteId>('completa');
  const [lastTick, setLastTick] = useState<string | null>(null);
  const [busy, setBusy] = useState(false);
  useEffect(() => { loadFlows().then((r) => { setCfg(r.config); setLastTick(r.lastTick); }).catch((e) => toast.show(e.message)); }, []);
  if (!cfg) return <div className="page"><p className="meta">Cargando…</p></div>;

  const setStep = (s: StepId, k: 'model' | 'effort' | 'maxTurns', v: string | number) =>
    setCfg({ ...cfg, routes: { ...cfg.routes, [route]: { ...cfg.routes[route], [s]: { ...cfg.routes[route][s]!, [k]: v } } } });
  const setAuto = (k: keyof FlowConfig['automation'], v: boolean | number) => setCfg({ ...cfg, automation: { ...cfg.automation, [k]: v } });
  const save = async () => { setBusy(true); try { setCfg(await saveFlows(cfg)); toast.show('Flujos guardados'); } catch (e) { toast.show((e as Error).message); } finally { setBusy(false); } };
  const tick = async () => { try { toast.show(await tickAutomation()); } catch (e) { toast.show((e as Error).message); } };

  return (
    <div className="page">
      <header className="page-head">
        <h1>Flujos</h1>
        <button type="button" className="btn pri" disabled={busy || !hasToken()} onClick={save}>{busy ? 'Guardando…' : 'Guardar'}</button>
      </header>

      <section className="box" style={{ padding: '16px 20px', display: 'flex', flexDirection: 'column', gap: 14 }}>
        <div style={{ display: 'flex', alignItems: 'center', gap: 12, flexWrap: 'wrap' }}>
          <h2 style={{ margin: 0, fontSize: 15, fontWeight: 600, flexGrow: 1 }}>Automatización de tus tickets</h2>
          <label style={{ display: 'flex', gap: 8, alignItems: 'center' }}>
            <input type="checkbox" checked={cfg.automation.enabled} onChange={(e) => setAuto('enabled', e.target.checked)} />
            {cfg.automation.enabled ? 'Encendida' : 'Apagada'}
          </label>
          <button type="button" className="btn" disabled={!hasToken()} onClick={tick}>Revisar ahora</button>
        </div>
        <p className="meta" style={{ margin: 0 }}>
          Toma tus tickets asignados del sprint que no tengan corrida, uno a la vez, de lunes a viernes en el horario de abajo. Si es subtarea, lee la historia principal y sus hermanas.
          Avanza sola: aprueba el plan si no cambia el alcance y corrige los hallazgos altos y medios. Se detiene y te pregunta si algo falla dos veces igual o se agotan 3 vueltas. Nunca sube la rama ni abre el PR.
          {lastTick ? ` Última revisión: ${new Date(lastTick).toLocaleTimeString('es-MX')}.` : ''}
        </p>
        <div style={{ display: 'flex', gap: 18, flexWrap: 'wrap', alignItems: 'center' }}>
          <label className="meta">Desde <input className="input" style={{ width: 70 }} type="number" min={0} max={23} value={cfg.automation.startHour} onChange={(e) => setAuto('startHour', Number(e.target.value))} /></label>
          <label className="meta">Hasta <input className="input" style={{ width: 70 }} type="number" min={1} max={24} value={cfg.automation.endHour} onChange={(e) => setAuto('endHour', Number(e.target.value))} /></label>
          <label className="meta">Pausar arriba de <input className="input" style={{ width: 80 }} type="number" min={30} max={100} value={Math.round(cfg.automation.usageThreshold * 100)} onChange={(e) => setAuto('usageThreshold', Number(e.target.value) / 100)} />% de la ventana de 5 h</label>
          <label className="meta" style={{ display: 'flex', gap: 8, alignItems: 'center' }}>
            <input type="checkbox" checked={cfg.automation.useApiKey} onChange={(e) => setAuto('useApiKey', e.target.checked)} />
            Usar API key (ANTHROPIC_API_KEY) en lugar de tu plan para las corridas automáticas
          </label>
        </div>
      </section>

      <section style={{ display: 'flex', flexDirection: 'column', gap: 12 }}>
        <div style={{ display: 'flex', gap: 6 }} role="radiogroup" aria-label="Ruta">
          {(['completa', 'rapida'] as RouteId[]).map((r) => <button key={r} type="button" className="chip" role="radio" aria-checked={route === r} onClick={() => setRoute(r)}>{r === 'completa' ? 'Ruta completa' : 'Ruta rápida'}</button>)}
        </div>
        <p className="meta" style={{ margin: 0 }}>{route === 'completa' ? 'Historias, varios archivos o cambios de API.' : 'Errores de un solo repo, hasta 3 archivos y sin cambios de API. La propone enrich; el crítico la confirma o la manda a la completa.'}</p>
        <div className="box" style={{ overflowX: 'auto' }}>
          <table className="f-table">
            <thead><tr><th>Paso</th><th>Qué hace</th><th>Modelo</th><th>Esfuerzo</th><th>Pasos máx.</th></tr></thead>
            <tbody>{ROUTES[route].map((s) => { const c = cfg.routes[route][s]!; return (
              <tr key={s}>
                <td className="mono">{s}</td>
                <td className="meta">{WHAT[s]}</td>
                <td><select className="select" aria-label={`Modelo de ${s}`} value={c.model} onChange={(e) => setStep(s, 'model', e.target.value)}>{MODELS.map((m) => <option key={m}>{m}</option>)}</select></td>
                <td><select className="select" aria-label={`Esfuerzo de ${s}`} value={c.effort} onChange={(e) => setStep(s, 'effort', e.target.value)}>{EFFORTS.map((m) => <option key={m}>{m}</option>)}</select></td>
                <td><input className="input" aria-label={`Pasos máximos de ${s}`} style={{ width: 70 }} type="number" min={5} max={200} value={c.maxTurns} onChange={(e) => setStep(s, 'maxTurns', Number(e.target.value))} /></td>
              </tr>); })}</tbody>
          </table>
        </div>
        <p className="meta" style={{ margin: 0 }}>Siempre prohibido, en todos los pasos: push y merge desde el agente, tocar package.json, lockfiles, .env o configuración, archivos fuera de src/, llamadas nuevas a la red y secretos. La compuerta revisa cada cambio y descarta lo que no cumple.</p>
      </section>
    </div>
  );
}
