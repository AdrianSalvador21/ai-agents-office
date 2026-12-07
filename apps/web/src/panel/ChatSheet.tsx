// The chat sheet over the panel: who you are talking to, what they will do, the conversation (with suggested
// answers parsed from the last message) and the reply box.
import type { JSX } from 'react';
import { useEffect, useRef, useState, type FormEvent } from 'react';
import { stratisManifest } from '@office/business-stratis';
import { DETAILS, SKILLS } from '@office/business-stratis/web';
import { MODE, md, token } from '../lib/util.ts';
import { consoleStore } from '../state/console.ts';
import { useStore, useUi } from '../app/context.tsx';

const STATUS_ES: Record<string, string> = { thinking: 'pensando…', waiting: 'esperando tu respuesta', done: 'terminado', error: 'error', cancelled: 'cancelado' };
const STATUS_TONE: Record<string, string> = { thinking: 'ink', waiting: 'solid', done: '', error: 'danger', cancelled: 'faint' };

interface Opt { n: number; label: string; send: string; rec: boolean }
// Numbered options at the end of the last assistant message, grouped per question.
function parseOptions(text: string): { question: string; options: Opt[] }[] {
  const lines = String(text || '').replace(/\r/g, '').split('\n'); const groups: { question: string; options: Opt[] }[] = []; let cur: { question: string; options: Opt[] } | null = null; let lastQ = '';
  for (const raw of lines) {
    const m = /^\s*(?:[-*]\s*)?\**\s*(\d+)[.)]\**\s+(.+?)\s*$/.exec(raw);
    if (m) {
      const n = Number(m[1]); const label = m[2].replace(/\*\*/g, '').trim();
      if (!cur || n === 1 || n !== cur.options.length + 1) { cur = { question: lastQ, options: [] }; groups.push(cur); }
      const rec = /\((recomendad[oa]|recommended)\)/i.test(label);
      cur.options.push({ n, label, send: label.replace(/\s*\((recomendad[oa]|recommended)\)\s*/ig, ' ').replace(/\s+/g, ' ').trim(), rec });
    } else if (raw.trim()) { lastQ = raw.replace(/[*#>_`]/g, '').trim(); if (!/^\s{2,}/.test(raw)) cur = null; }
  }
  return groups.filter((gr) => gr.options.length >= 2);
}

export function ChatSheet() {
  const ui = useUi();
  const conv = useStore(consoleStore);
  const msgs = useRef<HTMLDivElement>(null);
  const [arg, setArg] = useState('');
  const [replyText, setReply] = useState('');
  const current = conv.current;
  const t = current ? conv.threads.find((x) => x.id === conv.byChar[current]) : undefined;
  const evs = (t && conv.events[t.id]) || [];
  const showForm = !!current && (!t || conv.fresh === current);

  // Prefill the start form when the panel opens a conversation with an argument.
  useEffect(() => { setArg(conv.prefill && conv.prefill.char === current ? conv.prefill.arg : ''); }, [current, conv.prefill, conv.fresh]);
  useEffect(() => { if (msgs.current) msgs.current.scrollTop = msgs.current.scrollHeight; });

  const close = <button type="button" className="p-round" data-chat-close aria-label="Cerrar la conversación" onClick={ui.closeChat}>✕</button>;
  let body: JSX.Element;
  if (MODE !== 'mock' && !token) {
    body = <><div className="th-who"><div><strong>Conversaciones</strong></div><button type="button" className="p-round" aria-label="Cerrar" onClick={ui.closeChat}>✕</button></div><p className="console-note">Para conversar con el equipo abre la dirección con el token que imprime el servidor al arrancar (<code>npm start</code>). Sin el token, el resto del panel funciona igual.</p></>;
  } else if (!current) {
    body = <p className="console-note">Elige a alguien en Equipo o haz clic en un personaje de la oficina.</p>;
  } else {
    const r = stratisManifest.characters.find((c) => c.id === current);
    const sk = SKILLS[current];
    const head = (
      <>
        <div className="th-who"><span className="th-av" aria-hidden="true">{((r && (r.person || r.name)) || '?').charAt(0)}</span><div><strong>{r ? r.person || r.name : current}</strong><span>{(r && r.does) || ''}</span></div>{close}</div>
        {DETAILS[current] ? <details className="th-what"><summary>Qué va a hacer</summary><p>{DETAILS[current]}</p></details> : null}
        <div className="th-head">
          {t ? <span className={'pill ' + (STATUS_TONE[t.status] || '')}>{STATUS_ES[t.status] || t.status}</span> : null}
          <span className="th-actions">
            {t && t.status === 'thinking' ? <button type="button" className="btn ghost" onClick={() => conv.cancel(t.id)}>Cancelar</button> : null}
            {t && t.status === 'waiting' ? <button type="button" className="btn ghost" title="Termina la espera sin mandar nada a Claude" onClick={() => conv.close(t.id)}>Cerrar conversación</button> : null}
            {t && t.status !== 'thinking' ? <button type="button" className="btn ghost" onClick={() => conv.newConversation()}>Nueva conversación</button> : null}
          </span>
        </div>
        {t && t.note ? <p className="console-note">{t.note}</p> : null}
        {MODE === 'mock' ? <p className="console-note">Modo ejemplo: la conversación es simulada y no llama a Claude.</p> : null}
      </>
    );
    if (showForm) {
      const submit = (e: FormEvent) => { e.preventDefault(); conv.startThread(current, arg.trim()); };
      body = (
        <>{head}
          <form className="start-form" onSubmit={submit}>
            <label htmlFor="console-arg">{sk && sk.persona ? '¿Qué necesitas?' : '¿Sobre qué ticket o tema? (puedes dejarlo vacío si no aplica)'}</label>
            <div className="row"><input id="console-arg" className="search" maxLength={500} autoComplete="off" placeholder={sk ? sk.hint : ''} value={arg} autoFocus={!!conv.prefill} onChange={(e) => setArg(e.target.value)} />
              <button type="submit" className="btn">Empezar</button></div>
            {conv.lastError ? <p className="console-err">{conv.lastError}</p> : null}
          </form>
        </>
      );
    } else {
      const thr = t!;
      const parts: JSX.Element[] = []; let tools: { label: string; target: string }[] = []; let lastText = '';
      const flush = () => { if (tools.length) { const list = tools; parts.push(<div key={'t' + parts.length} className="tools">{list.map((x, i) => <span key={i} className="tchip">{x.label}{x.target ? ' · ' + x.target : ''}</span>)}</div>); tools = []; } };
      evs.forEach((ev, i) => {
        if (ev.type === 'tool') { tools.push(ev); return; }
        flush();
        if (ev.type === 'user') parts.push(<div key={i} className="msg user">{ev.text}</div>);
        else if (ev.type === 'text') { parts.push(<div key={i} className="msg bot" dangerouslySetInnerHTML={{ __html: md(ev.text) }} />); lastText = ev.text; }
        else if (ev.type === 'note') parts.push(<p key={i} className="console-note">{ev.text}</p>);
        else if (ev.type === 'result') parts.push(<p key={i} className="msg-meta">{ev.turns} pasos{ev.cost ? ` · ~US$${Number(ev.cost).toFixed(2)}` : ''}{ev.error ? ' · ' + ev.error : ''}</p>);
      });
      flush();
      if (thr.status === 'thinking') parts.push(<p key="typing" className="msg-meta typing">pensando…</p>);
      const groups = thr.status === 'waiting' ? parseOptions(lastText) : [];
      const sel = conv.multi[thr.id] || {};
      const canReply = thr.status !== 'thinking' && thr.resumable !== false;
      const send = (e: FormEvent) => { e.preventDefault(); const text = replyText.trim(); if (text) { conv.reply(thr.id, text); setReply(''); } };
      body = (
        <>{head}
          <div className="msgs" id="msgs" ref={msgs}>{parts}</div>
          {groups.length === 1 ? (
            <div className="opts">{groups[0].options.map((o) => <button key={o.n} type="button" className={'opt' + (o.rec ? ' rec' : '')} onClick={() => conv.reply(thr.id, o.send)}>{o.n}. {o.label}</button>)}</div>
          ) : groups.length > 1 ? (
            <>
              {groups.map((gr, gi) => (
                <div key={gi} className="optgroup"><p className="optq">{gi + 1}) {gr.question || 'Pregunta ' + (gi + 1)}</p>
                  <div className="opts">{gr.options.map((o) => <button key={o.n} type="button" className={'opt' + (o.rec ? ' rec' : '') + (sel[gi] === o.send ? ' on' : '')} aria-pressed={sel[gi] === o.send} onClick={() => conv.pick(thr.id, gi, o.send)}>{o.n}. {o.label}</button>)}</div>
                </div>
              ))}
              <button type="button" className="btn" disabled={Object.keys(sel).length !== groups.length} onClick={() => conv.reply(thr.id, Array.from({ length: groups.length }, (_, k) => `${k + 1}) ${sel[k] || ''}`).join(' '))}>Enviar respuestas</button>
            </>
          ) : null}
          <form className="reply-form" onSubmit={send}>
            <textarea id="console-reply" className="search" rows={2} maxLength={4000} placeholder={thr.status === 'thinking' ? 'Espera a que termine este turno…' : 'Escribe tu respuesta'} disabled={!canReply} value={replyText}
              onChange={(e) => setReply(e.target.value)} onKeyDown={(e) => { if (e.key === 'Enter' && !e.shiftKey) { e.preventDefault(); e.currentTarget.form?.requestSubmit(); } }} />
            <button type="submit" className="btn" disabled={!canReply}>Enviar</button>
          </form>
          {conv.lastError ? <p className="console-err">{conv.lastError}</p> : null}
        </>
      );
    }
  }
  return (
    <aside className="chat-sheet" id="chat-sheet" aria-label="Conversación" hidden={!ui.chatOpen}>
      <section className="thread" id="thread-view" aria-live="polite">{body}</section>
    </aside>
  );
}
