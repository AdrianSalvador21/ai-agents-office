/* Adrian's Office — Mi día: one page (daily · meetings · hours) plus "Días anteriores", and the daily preview,
   agenda and "Mientras no estabas" blocks of Hoy.
   Reads GET api/myday; every change goes through OfficeConsole.post (token). Karen is the planner character. */
(function () {
  'use strict';
  const $ = (s, r) => (r || document).querySelector(s);
  const esc = (s) => String(s == null ? '' : s).replace(/[&<>"']/g, (c) => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' }[c]));
  const store = {
    get: (k) => { try { return localStorage.getItem(k); } catch (e) { return null; } },
    set: (k, v) => { try { localStorage.setItem(k, v); } catch (e) { /* storage unavailable */ } },
  };
  const MODE = window.OFFICE_MODE || (new URLSearchParams(location.search).get('mock') === '1' ? 'mock' : 'live');
  const POLL_MS = 20000;
  const ACTIVITIES = ['Implementación', 'Análisis', 'Documentación', 'QA', 'Reunión', 'Daily', 'Otro'];

  let st = null;               // GET api/myday
  let dailies = null;          // history list
  let page = 'hoy';             // 'hoy' (the day) | 'anteriores' (past dailies and hours)
  let dirty = false;           // daily textarea edited and not saved
  let editing = null;          // block id being edited
  let confirmRegister = false;
  let openMeeting = null;      // index of the expanded meeting prep
  let openDay = null;          // date expanded in Historial
  let editDay = null;          // date being edited in Historial
  let query = '';
  let error = '';

  const app = () => window.OfficeApp || {};
  const toast = (m) => app().toast && app().toast(m);
  const post = (route, body) => window.OfficeConsole.post('api/myday/' + route, Object.assign({ date: st && st.date }, body || {}));
  const canAct = () => window.OfficeConsole && window.OfficeConsole.hasToken() && MODE !== 'mock';
  const NO_TOKEN = 'Abre la URL con el token que imprime el servidor (…/?k=…) para usar estos botones.';
  const dis = () => (canAct() ? '' : ` disabled title="${esc(NO_TOKEN)}"`);
  const hm = (isoStr) => String(isoStr || '').slice(11, 16).replace(/^0/, '');
  const fmtMin = (m) => (m >= 60 ? `${Math.floor(m / 60)} h${m % 60 ? ' ' + String(m % 60).padStart(2, '0') : ''}` : `${m} min`);
  const busy = (name) => !!(st && st.busy && st.busy.includes(name));
  const rel = (iso) => { if (!iso) return ''; const d = new Date(iso); return `${d.getHours()}:${String(d.getMinutes()).padStart(2, '0')}`; };

  // Small, safe markdown: headings, bold, code, bullets and checkboxes (Karen's preps).
  function mdLite(text) {
    const out = []; let list = false;
    for (const raw of String(text || '').split(/\r?\n/)) {
      const line = esc(raw).replace(/\*\*([^*]+)\*\*/g, '<strong>$1</strong>').replace(/`([^`]+)`/g, '<code>$1</code>');
      const li = /^\s*[-*]\s+(\[[ xX]\]\s+)?(.*)$/.exec(line);
      if (li) {
        if (!list) { out.push('<ul>'); list = true; }
        out.push(`<li>${li[1] ? (/x/i.test(li[1]) ? '☑ ' : '☐ ') : ''}${li[2]}</li>`); continue;
      }
      if (list) { out.push('</ul>'); list = false; }
      const h = /^#{1,4}\s+(.*)$/.exec(line);
      if (h) out.push(`<h4>${h[1]}</h4>`); else if (line.trim()) out.push(`<p>${line}</p>`);
    }
    if (list) out.push('</ul>');
    return out.join('');
  }
  async function copy(text) {
    try { await navigator.clipboard.writeText(text); toast('Copiado'); } catch (e) { toast('No se pudo copiar: selecciona el texto'); }
  }

  // ---------------------------------------------------------------- data
  // force = the user did something: always redraw. Without it (the 20 s poll) the view is left alone while you type.
  async function load(force) {
    if (MODE === 'mock') return;
    try {
      const r = await fetch('api/myday', { cache: 'no-store' });
      if (!r.ok) throw new Error('HTTP ' + r.status);
      st = await r.json(); error = '';
    } catch (e) { error = 'No se pudo leer Mi día: ' + e.message; }
    render(force);
  }
  async function loadDailies() {
    try { const r = await fetch('api/myday/dailies', { cache: 'no-store' }); dailies = (await r.json()).dailies || []; } catch (e) { dailies = []; }
    render(true);
  }
  async function act(route, body, okMsg) {
    try { const r = await post(route, body); if (okMsg) toast(okMsg); await load(true); return r; }
    catch (e) { toast(e.message); return null; }
  }

  // ---------------------------------------------------------------- Hoy: briefing card
  function renderHoyBlocks() {
    const dEl = $('#hoy-daily'); const aEl = $('#hoy-agenda'); const sEl = $('#hoy-since');
    if (!dEl || MODE === 'mock') return;
    if (!st) { dEl.innerHTML = `<p class="p-empty">${esc(error || 'Cargando…')}</p>`; aEl.innerHTML = ''; return; }
    const d = st.daily; const gen = busy('daily:' + st.date);
    $('#hoy-daily-hint').textContent = d ? (d.origin === 'editado' ? 'editado por ti' : d.generatedAt ? `lo escribió Karen a las ${rel(d.generatedAt)}` : '') : '';
    dEl.innerHTML = d ? `<div class="p-daily"><p>${esc(d.text.split(/\n\s*\n/)[0].slice(0, 260))}${d.text.length > 260 ? '…' : ''}</p>
        <div class="p-card-a"><button type="button" class="btn" data-md-act="copy-hoy">Copiar</button><button type="button" class="btn ghost" data-md-page="hoy" data-md-go-view="1">Leer y editar</button></div></div>`
      : `<p class="p-empty">${gen ? 'Karen está escribiendo tu daily…' : st.today === st.date && new Date().getHours() < 8 ? 'Karen lo escribe a las 8:00.' : 'Todavía no hay daily de hoy.'}</p>`;
    const ms = (st.meetings || []);
    aEl.innerHTML = ms.length ? `<ul class="p-agenda">${ms.map((m) => `<li class="${m.preparable ? '' : 'routine'}"><span class="mono">${hm(m.start)}</span><span>${esc(m.subject)}${m.prep && m.prep.status === 'ok' ? ' <em>· preparada</em>' : ''}</span></li>`).join('')}</ul>`
      : `<p class="p-empty">${st.agendaState === 'ok' ? 'Sin reuniones hoy.' : st.agendaState === 'sin-cuenta' ? 'Outlook clásico no tiene una cuenta configurada.' : 'No se pudo leer Outlook.'}</p>`;
    const b = st.briefing; const since = b && b.date === st.today ? b.since || [] : [];
    $('#hoy-since-sec').hidden = !since.length;
    // One line per ticket: its latest news (the list is in time order).
    const last = new Map(); for (const x of since) { last.delete(x.key); last.set(x.key, x); }
    const lines = [...last.values()].reverse();
    sEl.innerHTML = lines.slice(0, 5).map((x) => `<li class="${x.kind === 'fail' ? 'fail' : x.kind === 'ok' ? 'ok' : ''}"><span><b>${esc(x.key)}</b> ${esc(x.text)}</span></li>`).join('')
      + (lines.length > 5 ? `<li class="more"><span>y ${lines.length - 5} más</span></li>` : '');
  }

  function renderDaily() {
    const d = st.daily; const gen = busy('daily:' + st.date);
    if (!d) {
      return `<div class="md-empty"><p>${gen ? 'Karen está escribiendo tu daily…' : 'Todavía no hay daily de hoy. Karen lo escribe a las 8:00, o cuando abres el tablero después de esa hora.'}</p>
        ${gen ? '' : `<button type="button" class="btn" data-md-act="regen"${dis()}>Generar ahora</button>`}</div>`;
    }
    const newer = d.generated && d.origin === 'editado' && d.generated !== d.text && d.generatedAt && d.savedAt && d.generatedAt > d.savedAt;
    const src = d.sources || [];
    const when = [gen ? 'Karen está escribiendo uno nuevo…' : d.generatedAt ? `Karen lo escribió a las ${rel(d.generatedAt)}` : '', d.savedAt ? `guardaste cambios a las ${rel(d.savedAt)}` : dirty ? 'tienes cambios sin guardar' : ''].filter(Boolean).join(' · ');
    return `${when ? `<p class="note">${esc(when)}</p>` : ''}
      <label class="sr-only" for="md-daily">Texto del daily</label>
      <textarea id="md-daily" class="md-text" spellcheck="true">${esc(d.text)}</textarea>
      <div class="md-acts"><button type="button" class="btn" data-md-act="copy">Copiar</button>
        <button type="button" class="btn ghost" data-md-act="save"${dis()}>Guardar cambios</button>
        <button type="button" class="btn quiet" data-md-act="regen"${dis()}${gen ? ' disabled' : ''}>Escribir otro</button></div>
      ${newer ? '<p class="note">Karen escribió un borrador nuevo después de tu edición. <button type="button" class="link" data-md-act="usegen">Usar el borrador nuevo</button></p>' : ''}
      ${src.length ? `<details class="md-src"><summary>De dónde sacó Karen esto (${src.length})</summary><ul>${src.map((s) => `<li><span class="mono">${esc(s.src)}</span>${esc(s.text)}</li>`).join('')}</ul></details>` : ''}
      <p class="note">Llamadas, reuniones fuera de la agenda y temas personales no aparecen: agrégalos al editar.</p>`;
  }
  function renderMeetings() {
    const ms = st.meetings || [];
    if (!ms.length) return `<p class="empty">${st.agendaState === 'ok' ? 'No hay reuniones hoy en Outlook.' : st.agendaState === 'sin-cuenta' ? 'Outlook clásico no tiene una cuenta configurada.' : 'No se pudo leer Outlook.'}</p>`;
    return `<ul class="md-meet">${ms.map((m) => {
      const p = m.prep; const running = (p && p.status === 'running') || busy(`prep:${st.date}:${m.index}`);
      const startsAt = new Date(m.start); const auto = new Date(startsAt.getTime() - 3600000);
      const past = Date.now() > Date.parse(m.end);
      let state;
      if (!m.preparable) state = '<span class="pill faint">rutina</span>';
      else if (running) state = '<span class="pill ink">Karen preparando…</span>';
      else if (p && p.status === 'ok') state = `<span class="pill accent">preparada${p.auto ? ' sola' : ''}</span>`;
      else if (p && p.status === 'error') state = '<span class="pill danger">falló</span>';
      else if (p && p.status === 'skipped') state = '<span class="pill faint">no se prepara</span>';
      else state = `<span class="pill faint">${past ? 'sin preparar' : 'se prepara ' + esc(rel(auto.toISOString()))}</span>`;
      const open = openMeeting === m.index && p && p.status === 'ok';
      const acts = !m.preparable ? '' : [
        p && p.status === 'ok' ? `<button type="button" class="btn ghost" data-md-meet="${m.index}">${open ? 'Ocultar' : 'Ver preparación'}</button>` : '',
        !running && !past ? `<button type="button" class="btn ${p && p.status === 'ok' ? 'quiet' : 'ghost'}" data-md-act="prep" data-i="${m.index}"${dis()}>${p && p.status === 'ok' ? 'Rehacer' : 'Preparar ahora'}</button>` : '',
        !running && !past && !(p && p.status) ? `<button type="button" class="btn quiet" data-md-act="noprep" data-i="${m.index}"${dis()}>No preparar</button>` : '',
        p && p.status === 'skipped' ? `<button type="button" class="btn quiet" data-md-act="yesprep" data-i="${m.index}"${dis()}>Sí preparar</button>` : '',
        `<button type="button" class="btn quiet" data-md-talk="${esc(hm(m.start))}">Hablar con Karen</button>`,
      ].join('');
      return `<li class="${open ? 'open' : ''}"><div class="md-meet-row"><span class="mono">${hm(m.start)}–${hm(m.end)}</span><strong>${esc(m.subject)}</strong>${state}</div>
        ${p && p.status === 'error' ? `<p class="auto-err">${esc(p.error || 'error')}</p>` : ''}
        ${acts ? `<div class="md-acts">${acts}</div>` : ''}
        ${open ? `<div class="md-prep">${mdLite(p.text)}<p class="note">${p.auto ? 'Preparada automáticamente' : 'Preparada a pedido'} · ${esc(rel(p.createdAt))}${p.cost ? ` · ~US$${p.cost} de cuota` : ''}</p></div>` : ''}</li>`;
    }).join('')}</ul>
    <p class="note">Karen prepara sola cada reunión real (no el Daily, Parking Lot ni bloques de menos de 20 min) una hora antes: lee la invitación, tus avances y, si hay dudas concretas, Jira, Confluence o Figma.</p>`;
  }
  const weekend = () => { const d = new Date(st.date + 'T12:00:00').getDay(); return d === 0 || d === 6; };
  function renderHours() {
    if (weekend()) return '<p class="p-empty">Es fin de semana: no se registran horas.</p>';
    const h = st.hours; const date = st.date;
    if (!h) return `<p class="empty">${busy('hours:' + date) ? 'Calculando la propuesta…' : 'Sin propuesta todavía.'}</p>`;
    const written = h.written; const skipped = st.skipped;
    const state = skipped ? ['Hoy no se registra', 'faint'] : written ? [`Ya está en Tempo${h.trigger === 'manual' ? ' (a mano)' : ''}`, 'ink'] : ['Se registra a las 17:00', 'accent'];
    const total = 8 * 60; const startMs = (hh) => { const [a, b] = hh.split(':').map(Number); return (a * 60 + b) - (9 * 60 + 30); };
    const bar = [...(h.existing || []).map((e) => ({ ...e, manual: true })), ...h.blocks]
      .map((b) => ({ ...b, s: Math.max(0, startMs(b.start)), e: Math.min(total, startMs(b.start) + b.minutes) })).filter((b) => b.e > b.s)
      .map((b) => `<i style="left:${b.s / total * 100}%;width:${(b.e - b.s) / total * 100}%" class="${b.manual ? 'man' : b.key === (st.rules && st.rules.dailyKey) ? 'fix' : ''}" title="${esc(b.key)} ${esc(fmtMin(b.minutes))}"></i>`).join('');
    const blocks = h.blocks.map((b) => {
      if (editing === b.id && !written) {
        return `<li class="md-block edit"><form data-md-edit="${esc(b.id)}">
          <span class="mono">${esc(b.start)}</span>
          <label class="sr-only" for="md-k">Ticket</label><input id="md-k" name="key" class="search" value="${esc(b.key)}" maxlength="12" pattern="(SED|SSM|SSU)-[0-9]{1,6}">
          <label class="sr-only" for="md-a">Actividad</label><select id="md-a" name="activity">${ACTIVITIES.map((a) => `<option${a === b.activity ? ' selected' : ''}>${a}</option>`).join('')}</select>
          <label class="sr-only" for="md-m">Duración</label><select id="md-m" name="minutes">${Array.from({ length: 33 }, (_, i) => i * 15).map((m) => `<option value="${m}"${m === b.minutes ? ' selected' : ''}>${m ? fmtMin(m) : 'quitar'}</option>`).join('')}</select>
          <button type="submit" class="btn">Guardar</button><button type="button" class="btn quiet" data-md-act="canceledit">Cancelar</button></form></li>`;
      }
      return `<li class="md-block"><span class="mono">${esc(b.start)}</span>
        <div><div class="md-block-top"><b class="mono">${esc(b.key)}</b><span class="faint">[${esc(b.activity)}]</span><span class="mono dur">${esc(fmtMin(b.minutes))}</span></div>
        <span class="why">${esc(b.summary || '')}${b.summary ? ' · ' : ''}${esc(b.why || '')}${b.edited ? ' · editado' : ''}</span></div>
        ${written ? `<span class="pill faint">${b.worklogId ? 'en Tempo' : 'pendiente'}</span>` : `<button type="button" class="btn quiet" data-md-block="${esc(b.id)}"${dis()}>Editar</button>`}</li>`;
    }).join('');
    const manual = (h.existing || []).map((e) => `<li class="md-block man"><span class="mono">${esc(e.start)}</span><div><div class="md-block-top"><b class="mono">${esc(e.key)}</b><span class="faint">${e.auto ? '[auto]' : 'ya registrado por ti'}</span><span class="mono dur">${esc(fmtMin(e.minutes))}</span></div></div><span></span></li>`).join('');
    const regBtn = confirmRegister
      ? `<span class="ask">¿Escribir ${esc(fmtMin(h.blocks.reduce((s, b) => s + b.minutes, 0)))} en Jira ahora?</span><button type="button" class="btn" data-md-act="register"${dis()}>Sí, registrar</button><button type="button" class="btn quiet" data-md-act="noregister">No</button>`
      : `<button type="button" class="btn" data-md-act="askregister"${dis()}${written || skipped || busy('register:' + date) ? ' disabled' : ''}>${busy('register:' + date) ? 'Registrando…' : 'Registrar ahora'}</button>`;
    const next = (st.skippedDays || []).filter((d) => d !== date);
    return `<div class="md-hours-card">
        <div class="md-head"><strong>${esc(fmtMin(h.totalMinutes || 0))} ${written ? 'registradas' : 'propuestas'}</strong><span class="pill ${state[1]}">${state[0]}</span>
          ${h.locked && !written ? '<span class="pill faint">editada por ti</span>' : ''}</div>
        <p class="note">De 9:30 a 17:30. El daily y las reuniones van al ticket de reuniones; el resto se reparte según lo que trabajaste hoy.${written ? '' : ' Todavía no se escribe nada en Tempo.'}</p>
        <div class="md-bar" aria-hidden="true">${bar}</div>
        <div class="md-ticks mono"><span>9:30</span><span>12:00</span><span>15:00</span><span>17:30</span></div>
      </div>
      ${(h.notes || []).map((n) => `<p class="note">${esc(n)}</p>`).join('')}
      ${(h.errors || []).length ? `<p class="auto-err">No se pudo escribir: ${esc(h.errors.join(' · '))}</p>` : ''}
      <ul class="md-blocks">${manual}${blocks}</ul>
      <div class="md-acts">${regBtn}
        <button type="button" class="btn ghost" data-md-act="skip"${dis()}${written ? ' disabled' : ''}>${skipped ? 'Sí registrar hoy' : 'Hoy no registrar'}</button>
        ${written ? '' : `<button type="button" class="btn quiet" data-md-act="refresh"${dis()}${busy('hours:' + date) ? ' disabled' : ''}>${h.locked ? 'Descartar ediciones' : 'Recalcular'}</button>`}</div>
      <form class="md-skip" data-md-skipday="1"><label for="md-skipdate">Otro día sin registro (vacaciones, permiso)</label>
        <div class="row"><input id="md-skipdate" type="date" class="search" min="${esc(st.today)}"><button type="submit" class="btn ghost"${dis()}>Marcar</button></div>
        ${next.length ? `<p class="note">Sin registro: ${next.map((d) => `<button type="button" class="link" data-md-unskip="${esc(d)}" title="Quitar">${esc(d)} ✕</button>`).join(' ')}</p>` : ''}</form>
`;
  }
  function renderPastHours() {
    const hist = (st.hoursHistory || []).filter((x) => x.date !== st.date).slice(0, 8);
    return `<ul class="p-past">${hist.map((x) => `<li><span class="mono">${esc(x.date.slice(5))}</span><span>${esc(x.summaryText || (x.manualMinutes ? 'registrado por ti' : '—'))}</span>
      <span class="mono ${!x.written && !x.skipped && !x.before && !x.manualMinutes ? 'bad' : ''}">${x.skipped ? 'sin registro' : x.written ? '✓ ' + (x.trigger === 'manual' ? 'a mano' : 'automático') : x.before ? 'antes de Mi día' : x.manualMinutes ? 'a mano' : 'no registrado'}</span></li>`).join('')}</ul>`;
  }
  function renderHistory() {
    if (!dailies) { loadDailies(); return '<p class="empty">Cargando…</p>'; }
    const q = query.trim().toLowerCase();
    const list = dailies.filter((d) => !q || d.text.toLowerCase().includes(q) || d.date.includes(q));
    return `<label class="sr-only" for="md-q">Buscar en dailies</label><input id="md-q" class="search" type="search" placeholder="Buscar: SED-1601, Noemi, carga de cvs…" value="${esc(query)}">
      <ul class="md-days">${list.map((d) => {
        const open = openDay === d.date; const ed = editDay === d.date;
        return `<li class="${open ? 'open' : ''}"><button type="button" class="md-day" data-md-day="${esc(d.date)}" aria-expanded="${open}"><span class="mono">${esc(d.label)}</span><span class="first">${esc(d.first.replace(/^buen d[ií]a team[,!]? ?/i, ''))}</span><span class="faint mono">${esc(d.origin || '')}</span></button>
          ${open ? (ed ? `<form data-md-saveday="${esc(d.date)}"><textarea class="md-text" name="text">${esc(d.text)}</textarea><div class="md-acts"><button type="submit" class="btn"${dis()}>Guardar</button><button type="button" class="btn quiet" data-md-act="canceldayedit">Cancelar</button></div></form>`
            : `<div class="md-day-body"><p>${esc(d.text)}</p><div class="md-acts"><button type="button" class="btn" data-md-copyday="${esc(d.date)}">Copiar</button><button type="button" class="btn ghost" data-md-editday="${esc(d.date)}"${dis()}>Editar</button></div></div>`) : ''}</li>`;
      }).join('') || '<li class="empty">Sin resultados.</li>'}</ul>
      <p class="note">Un archivo por día en tu equipo (%LOCALAPPDATA%\\stratis-office\\daily): el texto actual y el borrador original de Karen.</p>`;
  }

  function render(force) {
    renderHoyBlocks();
    if (app().mydayChanged) app().mydayChanged();
    const body = $('#md-body'); if (!body) return;
    if (MODE === 'mock') { body.innerHTML = '<p class="empty">Mi día solo funciona con el servidor local (no en modo ejemplo).</p>'; return; }
    if (!st) { body.innerHTML = `<p class="empty">${esc(error || 'Cargando…')}</p>`; return; }
    // The poll never clobbers what you are typing; your own clicks always redraw.
    const active = document.activeElement;
    if (!force && active && (active.id === 'md-daily' || active.id === 'md-q' || (active.closest && active.closest('[data-md-edit], [data-md-saveday], .md-skip')))) return;
    if (!force && page === 'hoy' && dirty) return;
    const err = error ? `<p class="auto-err">${esc(error)}</p>` : '';
    const html = page === 'anteriores'
      ? `<button type="button" class="p-back" data-md-page="hoy">‹ Mi día</button>
         <div class="p-title"><h1>Días anteriores</h1><p>Tus dailies y las horas registradas de los últimos días.</p></div>${err}
         <section class="p-sec"><h2 class="p-h2">Horas</h2>${renderPastHours()}</section>
         <section class="p-sec"><h2 class="p-h2">Dailies</h2>${renderHistory()}</section>`
      : `<div class="p-title row"><div><h1>Mi día</h1><p>${esc(st.label || '')}</p></div><button type="button" class="link" data-md-page="anteriores">Días anteriores</button></div>${err}
         <section class="p-sec"><div class="p-sec-h"><h2>1. Tu daily</h2><span>${st.daily && st.daily.origin !== 'editado' ? 'borrador de Karen · puedes editarlo' : ''}</span></div>${renderDaily()}</section>
         <section class="p-sec"><div class="p-sec-h"><h2>2. Tus reuniones</h2><span>Karen prepara cada una 1 h antes</span></div>${renderMeetings()}</section>
         <section class="p-sec"><div class="p-sec-h"><h2>3. Tus horas</h2><span>${weekend() ? '' : st.skipped ? 'hoy no se registran' : 'se registran solas a las 17:00'}</span></div>${renderHours()}</section>`;
    const keepQ = page === 'anteriores' && active && active.id === 'md-q';
    body.innerHTML = html;
    if (keepQ) { const q = $('#md-q'); q.focus(); q.setSelectionRange(q.value.length, q.value.length); }
  }

  // ---------------------------------------------------------------- events
  document.addEventListener('click', async (e) => {
    const t = e.target;
    const pg = t.closest('[data-md-page]'); if (pg) { page = pg.dataset.mdPage; if (page === 'anteriores') dailies = null; if (pg.dataset.mdGoView && app().showView) app().showView('midia'); render(true); const v = $('#views'); if (v) v.scrollTop = 0; return; }
    const meet = t.closest('[data-md-meet]'); if (meet) { const i = Number(meet.dataset.mdMeet); openMeeting = openMeeting === i ? null : i; render(true); return; }
    const talk = t.closest('[data-md-talk]'); if (talk) { app().openConsole && app().openConsole('planner', `Ayúdame con la reunión de las ${talk.dataset.mdTalk}: `); return; }
    const blk = t.closest('[data-md-block]'); if (blk) { editing = blk.dataset.mdBlock; render(true); return; }
    const day = t.closest('[data-md-day]'); if (day) { openDay = openDay === day.dataset.mdDay ? null : day.dataset.mdDay; editDay = null; render(true); return; }
    const cd = t.closest('[data-md-copyday]'); if (cd) { const d = dailies.find((x) => x.date === cd.dataset.mdCopyday); if (d) copy(d.text); return; }
    const edd = t.closest('[data-md-editday]'); if (edd) { editDay = edd.dataset.mdEditday; render(true); return; }
    const un = t.closest('[data-md-unskip]'); if (un) { await act('hours/skip', { date: un.dataset.mdUnskip, on: false }, 'Día quitado'); return; }
    const a = t.closest('[data-md-act]'); if (!a) return;
    const i = a.dataset.i != null ? Number(a.dataset.i) : null;
    switch (a.dataset.mdAct) {
      case 'copy': copy(($('#md-daily') || {}).value || ''); break;
      case 'copy-hoy': if (st && st.daily) copy(st.daily.text); break;
      case 'save': { const r = await act('daily/save', { text: $('#md-daily').value }, 'Daily guardado'); if (r) { dirty = false; dailies = null; render(true); } break; }
      case 'regen': dirty = false; await act('daily/regenerate', {}, 'Karen está escribiendo el daily'); break;
      case 'usegen': if (st.daily) { await act('daily/save', { text: st.daily.generated }, 'Usando el borrador nuevo'); } break;
      case 'pause': await act('pause', { on: !st.paused }, st.paused ? 'Mi día reanudado' : 'Mi día en pausa'); break;
      case 'prep': await act('prep', { index: i }, 'Karen está preparando la reunión'); break;
      case 'noprep': await act('prep/skip', { index: i, on: true }); break;
      case 'yesprep': await act('prep/skip', { index: i, on: false }); break;
      case 'askregister': confirmRegister = true; render(true); break;
      case 'noregister': confirmRegister = false; render(true); break;
      case 'register': confirmRegister = false; await act('hours/register', {}, 'Registrando en Jira…'); break;
      case 'skip': await act('hours/skip', { on: !st.skipped }, st.skipped ? 'Hoy sí se registra' : 'Hoy no se registra'); break;
      case 'refresh': editing = null; await act('hours/refresh', {}, 'Recalculando…'); break;
      case 'canceledit': editing = null; render(true); break;
      case 'canceldayedit': editDay = null; render(true); break;
      default: break;
    }
  });
  document.addEventListener('submit', async (e) => {
    const f = e.target;
    if (f.matches('[data-md-edit]')) {
      e.preventDefault();
      const fd = new FormData(f);
      const r = await act('hours/edit', { id: f.dataset.mdEdit, key: String(fd.get('key') || '').toUpperCase().trim(), activity: fd.get('activity'), minutes: Number(fd.get('minutes')) }, 'Bloque actualizado');
      if (r) { editing = null; render(true); }
    } else if (f.matches('[data-md-saveday]')) {
      e.preventDefault();
      const r = await act('daily/save', { date: f.dataset.mdSaveday, text: new FormData(f).get('text') }, 'Daily guardado');
      if (r) { editDay = null; dailies = null; render(true); }
    } else if (f.matches('[data-md-skipday]')) {
      e.preventDefault();
      const d = ($('#md-skipdate') || {}).value;
      if (/^\d{4}-\d{2}-\d{2}$/.test(d || '')) await act('hours/skip', { date: d, on: true }, `${d}: sin registro de horas`);
    }
  });
  document.addEventListener('input', (e) => {
    if (e.target.id === 'md-daily') dirty = true;
    if (e.target.id === 'md-q') { query = e.target.value; render(true); }
  });

  window.OfficeMyDay = {
    viewShown: (name) => { if (name === 'midia') load(); },
    refresh: load,
    state: () => st,
    // Karen's switch in Equipo.
    setPaused: async (on) => { await post('pause', { on }); await load(true); },
    // "Ver preparación" from Hoy.
    openMeeting: (i) => { page = 'hoy'; openMeeting = i; render(true); requestAnimationFrame(() => { const el = document.querySelector('.md-meet li.open'); if (el && el.scrollIntoView) el.scrollIntoView({ block: 'start' }); }); },
  };
  if (MODE !== 'mock') { load(); setInterval(load, POLL_MS); }
  render(true);
})();
