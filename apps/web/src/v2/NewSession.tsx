// "What do you want to do": the mode decides what Claude runs (Idea and Pregunta only read; Ticket and Spec run the
// team's skills), the model can be overridden, and the new session opens on submit.
import { useState, type FormEvent, type KeyboardEvent } from 'react';
import type { SessionMode } from '@office/core';
import { hasToken } from '../lib/util.ts';
import { href } from './router.ts';
import { startSession, type ModelChoice } from './sessions.ts';
import { startRun } from './runs.ts';
import { toast } from './state.ts';

type Mode = SessionMode | 'flujo';
const MODES: { id: Mode; label: string; hint: string; placeholder: string }[] = [
  { id: 'idea', label: 'Idea', hint: 'Explora la idea con el código y el contexto. Solo lee.', placeholder: 'Describe la idea. Ej. “avisar a RH cuando una vacante lleva 30 días abierta”' },
  { id: 'ticket', label: 'Ticket', hint: 'Con una clave, lo trabaja con /stratis-sprint. Sin clave, redacta el ticket con /stratis-generate-task.', placeholder: 'SED-NNNN y lo que quieras pedir, o describe un fix sin ticket' },
  { id: 'spec', label: 'Spec', hint: 'Itera el spec con /stratis-spec: lee Jira, el código y las reglas y te pregunta lo que no puede deducir.', placeholder: 'SED-NNNN o descripción corta del cambio' },
  { id: 'pregunta', label: 'Pregunta', hint: 'Responde con evidencia del código y cita archivos. Solo lee.', placeholder: '¿Dónde se valida el correo en el registro de candidatos?' },
  { id: 'flujo', label: 'Flujo', hint: 'Lleva el ticket por enrich, plan, implement, integrador, code-review, qa y release. Te pregunta lo que necesite; no sube nada sin que lo pidas.', placeholder: 'SED-NNNN del ticket que quieres llevar por el flujo' },
];
const MODELS: { id: ModelChoice; label: string }[] = [
  { id: 'auto', label: 'Modelo automático' }, { id: 'haiku', label: 'haiku' }, { id: 'sonnet', label: 'sonnet' }, { id: 'opus', label: 'opus' },
];

export function NewSession({ autoFocus = false, initialMode = 'ticket' as Mode }: { autoFocus?: boolean; initialMode?: Mode }) {
  const [mode, setMode] = useState<Mode>(initialMode);
  const [route, setRoute] = useState<'auto' | 'rapida' | 'completa'>('auto');
  const [text, setText] = useState('');
  const [model, setModel] = useState<ModelChoice>('auto');
  const [busy, setBusy] = useState(false);
  const m = MODES.find((x) => x.id === mode)!;
  const can = hasToken() && text.trim().length > 0 && !busy;

  async function submit(e?: FormEvent) {
    e?.preventDefault();
    if (!can) return;
    setBusy(true);
    try {
      if (mode === 'flujo') {
        const key = (/\b(SED|SSM|SSU)-\d+\b/i.exec(text) || [''])[0].toUpperCase();
        if (!key) throw new Error('Escribe la clave del ticket (SED-NNNN).');
        const run = await startRun(key, route);
        setText('');
        location.hash = href('corridas', { id: run.id });
        return;
      }
      const s = await startSession(mode, text.trim(), model);
      setText('');
      location.hash = href('sesiones', { id: s.id });
    } catch (err) { toast.show((err as Error).message); } finally { setBusy(false); }
  }
  const onKey = (e: KeyboardEvent<HTMLTextAreaElement>) => { if (e.key === 'Enter' && (e.ctrlKey || e.metaKey)) void submit(); };

  return (
    <form className="ask" onSubmit={submit}>
      <label htmlFor="ask" className="cap">Qué quieres hacer</label>
      <textarea id="ask" rows={2} autoFocus={autoFocus} placeholder={m.placeholder} value={text} onChange={(e) => setText(e.target.value)} onKeyDown={onKey} maxLength={8000} />
      <div className="ask-row">
        <div className="modes" role="radiogroup" aria-label="Modo">
          {MODES.map((x) => (
            <button key={x.id} type="button" className="chip" role="radio" aria-checked={mode === x.id} onClick={() => setMode(x.id)}>{x.label}</button>
          ))}
        </div>
        {mode === 'flujo' ? (<>
          <label className="sr-only" htmlFor="ask-route">Ruta</label>
          <select id="ask-route" className="select" value={route} onChange={(e) => setRoute(e.target.value as typeof route)}>
            <option value="auto">Ruta automática</option><option value="rapida">Ruta rápida</option><option value="completa">Ruta completa</option>
          </select>
        </>) : (<>
          <label className="sr-only" htmlFor="ask-model">Modelo</label>
          <select id="ask-model" className="select" value={model} onChange={(e) => setModel(e.target.value as ModelChoice)}>
            {MODELS.map((x) => <option key={x.id} value={x.id}>{x.label}</option>)}
          </select>
        </>)}
        <button type="submit" className="btn pri" disabled={!can}>{busy ? 'Empezando…' : mode === 'flujo' ? 'Iniciar flujo' : 'Empezar sesión'}</button>
      </div>
      <span className="meta">{hasToken() ? m.hint + ' Ctrl+Enter para empezar.' : 'Para empezar sesiones abre la URL con el token que imprimió el servidor.'}</span>
    </form>
  );
}
