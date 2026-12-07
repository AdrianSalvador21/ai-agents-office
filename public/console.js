/* Adrian's Office — Consola: run stratis-* skills from the dashboard and talk to them through the characters.
   Live mode talks to /api/console/* with the startup token; mock mode simulates the conversations. */
(function () {
  'use strict';
  const $ = (s, r) => (r || document).querySelector(s);
  const esc = (s) => String(s == null ? '' : s).replace(/[&<>"']/g, (c) => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' }[c]));
  const params = new URLSearchParams(location.search);
  const MODE = window.OFFICE_MODE || (params.get('mock') === '1' ? 'mock' : 'live');

  // Token: read ?k= once, keep it for this tab only, and remove it from the address bar.
  let token = null;
  try { token = sessionStorage.getItem('officeToken'); } catch { /* storage blocked */ }
  if (params.get('k')) {
    token = params.get('k');
    try { sessionStorage.setItem('officeToken', token); } catch { /* storage blocked */ }
    params.delete('k');
    try { history.replaceState(null, '', location.pathname + (params.toString() ? '?' + params : '') + location.hash); } catch { /* sandboxed */ }
  }

  const SKILLS = {
    planner:     { skill: 'karen', persona: true, hint: 'Ej.: prepárame la reunión de las 12:15 · ¿cómo organizo mi día?' },
    sprint:      { skill: 'stratis-sprint', hint: '[SED-NNNN, opcional]' },
    specwriter:  { skill: 'stratis-spec', hint: 'descripción corta del cambio o SED-NNNN' },
    taskwriter:  { skill: 'stratis-generate-task', hint: '[opcional: descripción corta]' },
    implementer: { skill: 'stratis-spec-impl', hint: '<SED-NNNN | disciplina/KEY-slug>' },
    ecosystem:   { skill: 'stratis-ecosystem-impact', hint: 'descripción, ruta, tabla o worker' },
    qamatrix:    { skill: 'stratis-qa-matrix', hint: 'SED-NNNN [--update]' },
    qaauto:      { skill: 'stratis-qa-automate', hint: 'ruta de la matriz o del módulo' },
    hours:       { skill: 'stratis-log-hours', hint: '[SED-NNNN] [duración] ["descripción"]' },
    triage:      { skill: 'stratis-triage', hint: 'SED-NNNN' },
  };
  // What each conversation does, in plain words (the chat sheet's "Qué va a hacer").
  const DETAILS = {
    planner: 'Lee tu agenda de Outlook, lo que trabajaste y el sprint. Si le pides preparar una reunión, lee su invitación y, si hace falta, investiga en Jira, Confluence o Figma. Solo lee: no cambia nada.',
    sprint: 'Lista tus tickets abiertos del sprint (o toma el que le digas) y te lleva a escribir su plan con Sofía.',
    specwriter: 'Lee el ticket, el código y las reglas del equipo; te pregunta solo lo que no pudo deducir y guarda el plan para que Leo lo programe. No cambia código ni Jira sin preguntarte.',
    taskwriter: 'Investiga lo que le cuentes y redacta un ticket para Jira. Te lo muestra antes de crearlo.',
    implementer: 'Programa un plan aprobado paso a paso, te muestra cada cambio y prepara el PR. No sube nada sin tu confirmación.',
    ecosystem: 'Revisa qué repositorios y sistemas toca un cambio y qué se podría romper. Solo lee.',
    qamatrix: 'Diseña la matriz de pruebas de una historia para Xray, en el repo de QA.',
    qaauto: 'Automatiza los casos de una matriz de pruebas y corre el reporte.',
    hours: 'Registra horas en Jira (Tempo las toma). Tú das la duración; te muestra el registro antes de guardarlo.',
    triage: 'Investiga un ticket ahora mismo (sin esperar su ronda) y deja el análisis y las dudas en Jira.',
  };
  const ORDER = ['planner', 'sprint', 'specwriter', 'taskwriter', 'implementer', 'ecosystem', 'qamatrix', 'qaauto', 'hours', 'triage'];
  const STATUS_ES = { thinking: 'pensando…', waiting: 'esperando tu respuesta', done: 'terminado', error: 'error', cancelled: 'cancelado' };
  const STATUS_TONE = { thinking: 'ink', waiting: 'solid', done: '', error: 'danger', cancelled: 'faint' };
  const STATUS_SHORT = { thinking: 'trabajando', waiting: 'tu turno', done: 'listo', error: 'falló', cancelled: 'cancelado' };
  // What to show next to a name: the slash command, or "planificación" for Karen (not a skill).
  const cmdOf = (char) => (SKILLS[char] && SKILLS[char].persona ? 'planificación' : '/' + (SKILLS[char] ? SKILLS[char].skill : char));
  const role = (id) => (window.Office && window.Office.ROLES[id]) || { name: id, dot: '#888' };

  let threads = [];          // public thread info
  const byChar = {};         // char -> thread id (latest)
  let current = null;        // selected char
  const events = {};         // thread id -> events
  let streamCtl = null, streamId = null;
  const multi = {};          // thread id -> { groupIndex: optionText }
  let available = MODE === 'mock' || !!token;
  let lastError = '';
  let prefill = null;        // { char, arg } for the start form (from the panel's actions)

  // ---------------------------------------------------------------- transport (live / mock)
  async function api(method, route, body) {
    const r = await fetch('api/console/' + route, { method, headers: Object.assign({ 'X-Office-Token': token || '' }, body ? { 'Content-Type': 'application/json' } : {}), body: body ? JSON.stringify(body) : undefined, cache: 'no-store' });
    const j = await r.json().catch(() => ({}));
    if (!r.ok) throw new Error(j.error || 'Error ' + r.status);
    return j;
  }
  async function openStream(id) {
    if (streamId === id) return;
    if (streamCtl) streamCtl.abort();
    streamId = id; events[id] = []; streamCtl = new AbortController();
    if (MODE === 'mock') { events[id] = mock.events(id); render(); return; }
    try {
      const r = await fetch('api/console/stream?thread=' + encodeURIComponent(id), { headers: { 'X-Office-Token': token || '' }, signal: streamCtl.signal, cache: 'no-store' });
      if (!r.ok || !r.body) throw new Error('stream');
      const reader = r.body.getReader(); const dec = new TextDecoder(); let buf = '';
      for (;;) {
        const { value, done } = await reader.read(); if (done) break;
        buf += dec.decode(value, { stream: true });
        let k; let changed = false;
        while ((k = buf.indexOf('\n\n')) >= 0) {
          const chunk = buf.slice(0, k); buf = buf.slice(k + 2);
          const line = chunk.split('\n').find((l) => l.startsWith('data: ')); if (!line) continue;
          try { const ev = JSON.parse(line.slice(6)); if (ev.type === 'hello') { upsert(ev.thread); continue; } events[id].push(ev); if (ev.type === 'status') patchStatus(id, ev.status, ev.note); changed = true; } catch { /* skip */ }
        }
        if (changed && streamId === id) render();
      }
    } catch (e) { if (e.name !== 'AbortError') { /* reconnect on next poll */ streamId = null; } }
  }
  function upsert(t) { const i = threads.findIndex((x) => x.id === t.id); if (i >= 0) threads[i] = t; else threads.unshift(t); byCharIndex(); }
  function patchStatus(id, status, note) { const t = threads.find((x) => x.id === id); if (t) { t.status = status; t.note = note; t.updated = new Date().toISOString(); t.running = status === 'thinking'; } notifyChars(); }
  function byCharIndex() { for (const k of Object.keys(byChar)) delete byChar[k]; [...threads].sort((a, b) => a.updated.localeCompare(b.updated)).forEach((t) => { byChar[t.char] = t.id; }); }
  async function refreshThreads() {
    if (MODE === 'mock') { threads = mock.list(); byCharIndex(); notifyChars(); renderLists(); return; }
    if (!token) return;
    try { const j = await api('GET', 'threads'); threads = j.threads; byCharIndex(); available = true; lastError = ''; }
    catch (e) { available = !/token/i.test(e.message) ? available : false; lastError = e.message; }
    notifyChars(); renderLists();
    if (current && byChar[current] && streamId !== byChar[current]) openStream(byChar[current]);
  }

  async function start(char, arg) {
    const sk = SKILLS[char]; lastError = '';
    try {
      const t = MODE === 'mock' ? mock.start(char, arg) : (await api('POST', 'start', { skill: sk.skill, arg })).thread;
      upsert(t); streamId = null; await refresh(); openStream(t.id);
    } catch (e) { lastError = e.message; render(); }
  }
  async function reply(id, text) {
    lastError = '';
    try { if (MODE === 'mock') mock.reply(id, text); else await api('POST', 'reply', { thread: id, text }); delete multi[id]; patchStatus(id, 'thinking'); if (MODE === 'mock') events[id] = mock.events(id); render(); }
    catch (e) { lastError = e.message; render(); }
  }
  async function cancel(id) {
    try { if (MODE === 'mock') mock.cancel(id); else await api('POST', 'cancel', { thread: id }); } catch (e) { lastError = e.message; }
    refresh();
  }
  async function closeThread(id) {
    try { if (MODE === 'mock') mock.close(id); else await api('POST', 'close', { thread: id }); } catch (e) { lastError = e.message; }
    refresh(); notifyChars();
  }
  async function refresh() { await refreshThreads(); render(); }

  // ---------------------------------------------------------------- characters
  function characterStates() {
    const out = {}; const now = Date.now();
    for (const char of ORDER) {
      const t = threads.find((x) => x.id === byChar[char]); if (!t) continue;
      const age = now - Date.parse(t.updated);
      if (t.status === 'thinking') out[char] = { state: 'working', text: 'pensando…' };
      else if (t.status === 'waiting') out[char] = { state: 'waiting', text: 'esperando tu respuesta' };
      // Celebrate briefly, then go back to idle activities (the bubble keeps the last outcome).
      else if (t.status === 'done' && age < 20000) out[char] = { state: 'success', text: 'listo' };
      else if (t.status === 'error' && age < 60000) out[char] = { state: 'failed', text: t.note || 'error' };
      else if (t.status === 'done' || t.status === 'error' || t.status === 'cancelled') {
        const mins = Math.max(0, Math.round(age / 60000));
        const label = t.status === 'done' ? 'listo' : t.status === 'error' ? 'falló' : 'cancelado';
        out[char] = { state: 'idle', text: `${label} · ${mins < 1 ? 'ahora' : 'hace ' + (mins < 60 ? mins + ' min' : Math.round(mins / 60) + ' h')}` };
      }
    }
    return out;
  }
  function notifyChars() { if (window.OfficeApp && window.OfficeApp.refreshCharacters) window.OfficeApp.refreshCharacters(); }

  // ---------------------------------------------------------------- markdown (escape first)
  function inline(s) {
    return esc(s)
      .replace(/`([^`]+)`/g, '<code>$1</code>')
      .replace(/\*\*([^*]+)\*\*/g, '<strong>$1</strong>')
      .replace(/\[([^\]]+)\]\(([^)]+)\)/g, '$1');
  }
  function md(src) {
    const lines = String(src || '').replace(/\r/g, '').split('\n'); let out = '', i = 0;
    while (i < lines.length) {
      const l = lines[i];
      if (/^\s*```/.test(l)) { const code = []; i++; while (i < lines.length && !/^\s*```/.test(lines[i])) code.push(lines[i++]); i++; out += `<pre class="md-code"><code>${esc(code.join('\n'))}</code></pre>`; continue; }
      if (/^\s*\|.*\|\s*$/.test(l)) {
        const rows = []; while (i < lines.length && /^\s*\|.*\|\s*$/.test(lines[i])) rows.push(lines[i++]);
        const cells = (r) => r.trim().replace(/^\||\|$/g, '').split('|').map((c) => c.trim());
        const body = rows.filter((r) => !/^\s*\|[\s:|-]+\|\s*$/.test(r));
        out += '<div class="md-table"><table>' + body.map((r, k) => '<tr>' + cells(r).map((c) => (k === 0 ? `<th>${inline(c)}</th>` : `<td>${inline(c)}</td>`)).join('') + '</tr>').join('') + '</table></div>';
        continue;
      }
      if (/^\s*[-*]\s+/.test(l)) { let h = '<ul>'; while (i < lines.length && /^\s*[-*]\s+/.test(lines[i])) h += `<li>${inline(lines[i++].replace(/^\s*[-*]\s+/, ''))}</li>`; out += h + '</ul>'; continue; }
      if (/^\s*\d+[.)]\s+/.test(l)) { let h = '<ol>'; while (i < lines.length && /^\s*\d+[.)]\s+/.test(lines[i])) h += `<li>${inline(lines[i++].replace(/^\s*\d+[.)]\s+/, ''))}</li>`; out += h + '</ol>'; continue; }
      if (/^#{1,6}\s/.test(l)) { out += `<p class="md-h">${inline(l.replace(/^#+\s*/, ''))}</p>`; i++; continue; }
      if (!l.trim()) { i++; continue; }
      const para = []; while (i < lines.length && lines[i].trim() && !/^\s*(```|\||[-*]\s|\d+[.)]\s|#{1,6}\s)/.test(lines[i])) para.push(lines[i++]);
      out += `<p>${para.map(inline).join('<br>')}</p>`;
    }
    return out;
  }
  // Numbered options at the end of the last assistant message, grouped per question.
  function parseOptions(text) {
    const lines = String(text || '').replace(/\r/g, '').split('\n'); const groups = []; let cur = null, lastQ = '';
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

  // ---------------------------------------------------------------- render
  function relMin(ts) {
    const m = Math.max(0, Math.round((Date.now() - Date.parse(ts)) / 60000));
    return m < 1 ? 'ahora' : m < 60 ? `hace ${m} min` : m < 2880 ? `hace ${Math.round(m / 60)} h` : `hace ${Math.round(m / 1440)} d`;
  }
  function renderLists() {
    const team = $('#team');
    if (team) team.innerHTML = ORDER.map((char) => {
      const r = role(char); const t = threads.find((x) => x.id === byChar[char]);
      const last = t ? [t.arg || 'sin argumento', t.note, relMin(t.updated)].filter(Boolean).join(' · ') : 'sin conversación';
      const st = t ? t.status : null;
      return `<button type="button" class="mate${current === char ? ' on' : ''}${st === 'waiting' ? ' turn' : ''}" data-mate="${char}" data-chars="${char}">
        <span class="mate-id"><strong>${esc(r.name)}</strong><code>${esc(cmdOf(char))}</code></span>
        <span class="mate-last">${esc(last)}</span>
        <span class="pill ${st ? STATUS_TONE[st] || '' : 'faint'}">${esc(st ? STATUS_SHORT[st] || st : 'en espera')}</span></button>`;
    }).join('');
    const mini = $('#team-mini');
    if (mini) mini.innerHTML = ORDER.map((char) => {
      const t = threads.find((x) => x.id === byChar[char]);
      return `<button type="button" class="${current === char ? 'on' : ''}${t && t.status === 'waiting' ? ' turn' : ''}" data-mate="${char}" aria-pressed="${current === char}">${esc(role(char).name)}</button>`;
    }).join('');
    const list = $('#threads');
    if (list) {
      const open = threads.filter((t) => t.status !== 'cancelled' || Date.now() - Date.parse(t.updated) < 3600000).slice(0, 12);
      list.innerHTML = open.length ? open.map((t) => `<li><button type="button" class="thr${byChar[current] === t.id && current === t.char ? ' on' : ''}" data-thread="${esc(t.id)}" data-char="${esc(t.char)}">
          <span class="thr-name">${esc(role(t.char).person || role(t.char).name)} · ${esc(role(t.char).ask || role(t.char).does || '')}</span>
          <span class="thr-arg">${esc(t.arg || '')} · ${esc(relMin(t.updated))}</span>
          <span class="pill ${STATUS_TONE[t.status] || ''}">${esc(STATUS_SHORT[t.status] || t.status)}</span></button></li>`).join('') : '<li class="empty">Aún no hay conversaciones. Pídele algo a alguien de la lista de arriba.</li>';
    }
    const cnt = $('#console-count');
    if (cnt) cnt.textContent = threads.filter((t) => t.status === 'thinking' || t.status === 'waiting').length + ' activas';
    if (window.OfficeApp && window.OfficeApp.consoleChanged) window.OfficeApp.consoleChanged();
  }

  function render() {
    renderLists();
    const view = $('#thread-view'); if (!view) return;
    if (MODE !== 'mock' && !token) {
      view.innerHTML = '<div class="th-who"><div><strong>Conversaciones</strong></div><button type="button" class="p-round" data-chat-close aria-label="Cerrar">✕</button></div><p class="console-note">Para conversar con el equipo abre la dirección con el token que imprime el servidor al arrancar (<code>node dashboard/server.mjs</code>). Sin el token, el resto del panel funciona igual.</p>';
      return;
    }
    if (!current) { view.innerHTML = '<p class="console-note">Elige a alguien en Equipo o haz clic en un personaje de la oficina.</p>'; return; }
    const r = role(current); const sk = SKILLS[current];
    const tid = byChar[current]; const t = threads.find((x) => x.id === tid);
    const evs = (t && events[t.id]) || [];
    const head = `<div class="th-who"><span class="th-av" aria-hidden="true">${esc((r.person || r.name || '?').charAt(0))}</span><div><strong>${esc(r.person || r.name)}</strong><span>${esc(r.does || '')}</span></div>
      <button type="button" class="p-round" data-chat-close aria-label="Cerrar la conversación">✕</button></div>
      ${DETAILS[current] ? `<details class="th-what"><summary>Qué va a hacer</summary><p>${esc(DETAILS[current])}</p></details>` : ''}
      <div class="th-head">
      ${t ? `<span class="pill ${STATUS_TONE[t.status] || ''}">${esc(STATUS_ES[t.status] || t.status)}</span>` : ''}
      <span class="th-actions">${t && t.status === 'thinking' ? `<button type="button" class="btn ghost" data-cancel="${esc(t.id)}">Cancelar</button>` : ''}
      ${t && t.status === 'waiting' ? `<button type="button" class="btn ghost" data-close="${esc(t.id)}" title="Termina la espera sin mandar nada a Claude">Cerrar conversación</button>` : ''}
      ${t && t.status !== 'thinking' ? '<button type="button" class="btn ghost" data-new="1">Nueva conversación</button>' : ''}</span></div>
      ${t && t.note ? `<p class="console-note">${esc(t.note)}</p>` : ''}${MODE === 'mock' ? '<p class="console-note">Modo ejemplo: la conversación es simulada y no llama a Claude.</p>' : ''}`;
    if (!t || view.dataset.fresh === current) {
      view.innerHTML = head + `<form class="start-form" data-start="${esc(current)}">
        <label for="console-arg">${sk.persona ? '¿Qué necesitas?' : '¿Sobre qué ticket o tema? (puedes dejarlo vacío si no aplica)'}</label>
        <div class="row"><input id="console-arg" class="search" maxlength="500" autocomplete="off" placeholder="${esc(sk.hint)}" value="${prefill && prefill.char === current ? esc(prefill.arg) : ''}">
        <button type="submit" class="btn">Empezar</button></div>
        ${lastError ? `<p class="console-err">${esc(lastError)}</p>` : ''}</form>`;
      return;
    }
    const parts = []; let tools = [];
    const flush = () => { if (tools.length) { parts.push(`<div class="tools">${tools.map((x) => `<span class="tchip">${esc(x.label)}${x.target ? ' · ' + esc(x.target) : ''}</span>`).join('')}</div>`); tools = []; } };
    let lastText = '';
    for (const ev of evs) {
      if (ev.type === 'tool') { tools.push(ev); continue; }
      flush();
      if (ev.type === 'user') parts.push(`<div class="msg user">${esc(ev.text)}</div>`);
      else if (ev.type === 'text') { parts.push(`<div class="msg bot">${md(ev.text)}</div>`); lastText = ev.text; }
      else if (ev.type === 'note') parts.push(`<p class="console-note">${esc(ev.text)}</p>`);
      else if (ev.type === 'result') parts.push(`<p class="msg-meta">${esc(ev.turns)} pasos${ev.cost ? ` · ~US$${Number(ev.cost).toFixed(2)}` : ''}${ev.error ? ' · ' + esc(ev.error) : ''}</p>`);
    }
    flush();
    if (t.status === 'thinking') parts.push('<p class="msg-meta typing">pensando…</p>');
    const groups = t.status === 'waiting' ? parseOptions(lastText) : [];
    const sel = multi[t.id] || {};
    let opts = '';
    if (groups.length === 1) opts = `<div class="opts">${groups[0].options.map((o) => `<button type="button" class="opt${o.rec ? ' rec' : ''}" data-send="${esc(o.send)}">${esc(o.n)}. ${esc(o.label)}</button>`).join('')}</div>`;
    else if (groups.length > 1) {
      opts = groups.map((gr, gi) => `<div class="optgroup"><p class="optq">${esc(gi + 1)}) ${esc(gr.question || 'Pregunta ' + (gi + 1))}</p><div class="opts">${gr.options.map((o) => `<button type="button" class="opt${o.rec ? ' rec' : ''}${sel[gi] === o.send ? ' on' : ''}" data-group="${gi}" data-pick="${esc(o.send)}" aria-pressed="${sel[gi] === o.send}">${esc(o.n)}. ${esc(o.label)}</button>`).join('')}</div></div>`).join('')
        + `<button type="button" class="btn" data-send-multi="${groups.length}" ${Object.keys(sel).length === groups.length ? '' : 'disabled'}>Enviar respuestas</button>`;
    }
    const canReply = t.status !== 'thinking' && t.resumable !== false;
    view.innerHTML = head + `<div class="msgs" id="msgs">${parts.join('')}</div>${opts}
      <form class="reply-form" data-reply="${esc(t.id)}"><textarea id="console-reply" class="search" rows="2" maxlength="4000" placeholder="${t.status === 'thinking' ? 'Espera a que termine este turno…' : 'Escribe tu respuesta'}" ${canReply ? '' : 'disabled'}></textarea>
      <button type="submit" class="btn" ${canReply ? '' : 'disabled'}>Enviar</button></form>${lastError ? `<p class="console-err">${esc(lastError)}</p>` : ''}`;
    const box = $('#msgs'); if (box) box.scrollTop = box.scrollHeight;
  }

  // select(char) opens its latest conversation; select(char, arg) opens a new-conversation form with the argument filled in
  // (it never starts anything by itself: the user still presses Iniciar).
  function select(char, arg) {
    if (!SKILLS[char]) return;
    current = char; const view = $('#thread-view'); if (view) delete view.dataset.fresh;
    lastError = ''; prefill = null;
    const t = threads.find((x) => x.id === byChar[char]);
    if (arg != null && !(t && t.status === 'thinking')) { prefill = { char, arg: String(arg) }; if (view && t) view.dataset.fresh = char; }
    if (byChar[char]) openStream(byChar[char]);
    render();
    const inp = $('#console-arg'); if (inp && prefill) inp.focus();
  }

  document.addEventListener('click', (e) => {
    const m = e.target.closest('[data-mate]'); if (m) { select(m.dataset.mate); if (window.OfficeApp) window.OfficeApp.focusChar(m.dataset.mate); return; }
    const th = e.target.closest('[data-thread]'); if (th) { current = th.dataset.char; byChar[current] = th.dataset.thread; streamId = null; openStream(th.dataset.thread); const sh = document.getElementById('chat-sheet'); if (sh) sh.hidden = false; render(); return; }
    const c = e.target.closest('[data-cancel]'); if (c) { cancel(c.dataset.cancel); return; }
    const cl = e.target.closest('[data-close]'); if (cl) { closeThread(cl.dataset.close); return; }
    if (e.target.closest('[data-new]')) { const v = $('#thread-view'); v.dataset.fresh = current; render(); const inp = $('#console-arg'); if (inp) inp.focus(); return; }
    const s = e.target.closest('[data-send]'); if (s) { reply(byChar[current], s.dataset.send); return; }
    const p = e.target.closest('[data-pick]'); if (p) { const id = byChar[current]; multi[id] = multi[id] || {}; multi[id][p.dataset.group] = p.dataset.pick; render(); return; }
    const sm = e.target.closest('[data-send-multi]'); if (sm) { const id = byChar[current]; const sel = multi[id] || {}; const n = Number(sm.dataset.sendMulti); reply(id, Array.from({ length: n }, (_, k) => `${k + 1}) ${sel[k] || ''}`).join(' ')); }
  });
  document.addEventListener('submit', (e) => {
    const f = e.target;
    if (f.matches('[data-start]')) { e.preventDefault(); const v = $('#thread-view'); delete v.dataset.fresh; prefill = null; start(f.dataset.start, ($('#console-arg').value || '').trim()); }
    if (f.matches('[data-reply]')) { e.preventDefault(); const text = ($('#console-reply').value || '').trim(); if (text) reply(f.dataset.reply, text); }
  });
  document.addEventListener('keydown', (e) => { if (e.key === 'Enter' && !e.shiftKey && e.target && e.target.id === 'console-reply') { e.preventDefault(); e.target.form.requestSubmit(); } });

  // ---------------------------------------------------------------- mock conversations
  const mock = (() => {
    const list = []; const evs = {};
    const now = () => new Date().toISOString();
    const SCRIPTS = {
      'stratis-sprint': {
        tools: [['Jira', 'atlassianUserInfo'], ['Jira', 'searchJiraIssuesUsingJql'], ['Leyendo', 'README.md']],
        ask: 'Encontré **3 tickets abiertos** asignados a ti en SED.\n\n**¿Cuál quieres trabajar?**\n1. SED-1834 — Ajustar filtros de candidatos (recomendado)\n2. SED-1836 — Error al guardar una vacante\n3. SED-1838 — Texto del footer en el portal\n\n**¿Leo también el Figma ligado al ticket?**\n1. Sí, léelo (recomendado)\n2. No, solo el ticket',
        done: 'Listo. Tomé **SED-1834** con su Figma y se lo pasé a `/stratis-spec` con el contenido precargado.\n\n- Disciplina: frontend\n- Repo probable: `ES-eStratis-FE-Backoffice-ReactJS`\n\nCuando quieras, sigue con el Spec writer.',
      },
      default: {
        tools: [['Leyendo', 'SKILL.md'], ['Buscando archivos', 'context/**'], ['Subagente', 'stratis-investigator']],
        ask: 'Revisé el contexto del workspace.\n\n**¿Sigo con el análisis completo?**\n1. Sí, continúa (recomendado)\n2. No, detente aquí',
        done: 'Terminé. Este es un ejemplo de respuesta final; en el tablero real verás el resultado de la skill.',
      },
    };
    function push(id, ev) { (evs[id] = evs[id] || []).push(ev); if (streamId === id) render(); }
    function setStatus(t, s) { t.status = s; t.updated = now(); t.running = s === 'thinking'; push(t.id, { type: 'status', status: s }); refreshThreads(); if (streamId === t.id) render(); }
    function run(t, phase) {
      const sc = SCRIPTS[t.skill] || SCRIPTS.default;
      setStatus(t, 'thinking');
      if (phase === 'ask') {
        sc.tools.forEach(([label, target], i) => setTimeout(() => push(t.id, { type: 'tool', label, target }), 700 + i * 700));
        setTimeout(() => { push(t.id, { type: 'text', text: sc.ask }); push(t.id, { type: 'result', turns: 6, cost: 0.21 }); setStatus(t, 'waiting'); }, 3200);
      } else {
        setTimeout(() => push(t.id, { type: 'tool', label: 'Skill', target: 'stratis-spec' }), 900);
        setTimeout(() => { push(t.id, { type: 'text', text: sc.done }); push(t.id, { type: 'result', turns: 4, cost: 0.12 }); setStatus(t, 'done'); }, 2800);
      }
    }
    return {
      list: () => list.map((t) => ({ ...t })),
      events: (id) => evs[id] || [],
      start(char, arg) {
        const skill = SKILLS[char].skill;
        const t = { id: Math.random().toString(16).slice(2, 10), skill, char, arg, status: 'thinking', created: now(), updated: now(), running: true, resumable: true };
        list.unshift(t); evs[t.id] = [{ type: 'user', text: `/${skill}${arg ? ' ' + arg : ''}` }]; run(t, 'ask'); return { ...t };
      },
      reply(id, text) { const t = list.find((x) => x.id === id); if (!t) return; push(id, { type: 'user', text }); run(t, 'done'); },
      cancel(id) { const t = list.find((x) => x.id === id); if (t) setStatus(t, 'cancelled'); },
      close(id) { const t = list.find((x) => x.id === id); if (t) setStatus(t, 'done'); },
      seed() {
        const t = this.start('sprint', '');
        return t;
      },
    };
  })();

  // POST to another token-protected endpoint (the token stays inside this module).
  async function post(route, body) {
    if (MODE === 'mock') throw new Error('modo ejemplo');
    if (!token) throw new Error('Falta el token de la consola. Abre la URL que imprimió el servidor.');
    const r = await fetch(route, { method: 'POST', headers: { 'X-Office-Token': token, 'Content-Type': 'application/json' }, body: JSON.stringify(body), cache: 'no-store' });
    const j = await r.json().catch(() => ({}));
    if (!r.ok) throw new Error(j.error || 'Error ' + r.status);
    return j;
  }
  window.OfficeConsole = {
    select, characterStates, refresh, post, isRunnable: (id) => !!SKILLS[id], mode: MODE,
    hasToken: () => MODE === 'mock' || !!token,
    threads: () => threads.map((t) => ({ ...t })),
    name: (char) => role(char).name, skill: (char) => (SKILLS[char] ? SKILLS[char].skill : char), order: ORDER.slice(),
  };
  if (MODE === 'mock') { setTimeout(() => { mock.seed(); refreshThreads(); }, 1500); setInterval(refreshThreads, 1500); }
  else if (token) { refresh(); setInterval(refreshThreads, 3000); }
  else render();
})();
