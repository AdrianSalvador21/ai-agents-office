/* Adrian's Office — data panel, organized by intent: Hoy (what to do now) · Trabajo (where each ticket is) ·
   Equipo (who does what) · Mi día (myday.js). Talking to someone opens the chat sheet (console.js).
   Also wires the data to the office characters. */
(function () {
  'use strict';
  const POLL_MS = 15000;
  const $ = (s, r) => (r || document).querySelector(s);
  const esc = (s) => String(s == null ? '' : s).replace(/[&<>"']/g, (c) => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' }[c]));
  const store = {
    get: (k) => { try { return localStorage.getItem(k); } catch (e) { return null; } },
    set: (k, v) => { try { localStorage.setItem(k, v); } catch (e) { /* storage unavailable */ } },
  };

  const params = new URLSearchParams(location.search);
  const MODE = window.OFFICE_MODE || (params.get('mock') === '1' ? 'mock' : 'live');

  const VIEWS = ['hoy', 'trabajo', 'equipo', 'midia'];
  // The 6 steps every ticket goes through, in plain words (the Bienvenida explains them).
  const STEPS = ['Llegó', 'Investigado', 'Dudas resueltas', 'Plan escrito', 'Código', 'Revisión y pruebas'];
  const STEP_DONE = [
    'Está registrado en Jira.',
    'Nora lo investigó y dejó su análisis en Jira.',
    'Las dudas tienen respuesta.',
    'Hay un plan escrito.',
    'El código está listo en una rama.',
    'Revisado y probado.',
  ];
  const STEP_LATER = [
    '', 'Nora lo investigará en su próxima ronda.', 'Quien lo reportó responde las dudas.',
    'Se escribe el plan técnico con Sofía.', 'Leo (o Bruno, si es chico) lo programa.', 'El PR se revisa y QA lo prueba.',
  ];
  const GROUPS = [
    { id: 'tuyo', title: 'Te toca a ti' },
    { id: 'solos', title: 'Avanzando solos' },
    { id: 'esperando', title: 'Esperando a alguien más' },
    { id: 'recien', title: 'Recién llegados', fold: 'Nora los investiga sola en su próxima ronda.' },
    { id: 'sinfront', title: 'Sin frontend', fold: 'Nora solo los marcó: no tocan ningún frontend.' },
    { id: 'terminado', title: 'Terminados', fold: '' },
  ];
  const SCOPES = [['actual', 'Este sprint'], ['sprints', '+ anterior'], ['todo', 'Todos']];

  let data = null;
  let stale = false;
  let selected = null;
  let view = VIEWS.includes(store.get('office.view')) ? store.get('office.view') : 'hoy';
  let scopeMode = ['sprints', 'actual', 'todo'].includes(store.get('office.scope')) ? store.get('office.scope') : 'actual';
  let query = '';
  let openKey = null;            // ticket shown in the Trabajo detail
  let planOpen = false;          // plan summary expanded in the detail
  const unfolded = new Set();    // folded groups the user opened
  let confirmAsk = null;         // { target, until }
  let autoBusy = null;
  const autoError = {};

  // ---------------------------------------------------------------- formatting
  const hm = (d) => d.toLocaleTimeString('es-MX', { hour: '2-digit', minute: '2-digit', hour12: false });
  function fmtTime(ts) {
    if (!ts) return '—';
    const d = new Date(ts); const now = new Date();
    if (d.toDateString() === now.toDateString()) return hm(d);
    const y = new Date(now); y.setDate(now.getDate() - 1);
    if (d.toDateString() === y.toDateString()) return 'ayer ' + hm(d);
    return d.toLocaleDateString('es-MX', { day: 'numeric', month: 'short' }).replace('.', '') + ' ' + hm(d);
  }
  function fmtNext(ts) {
    if (!ts) return '—';
    const d = new Date(ts); const now = new Date();
    if (d.toDateString() === now.toDateString()) return 'hoy ' + hm(d);
    const t = new Date(now); t.setDate(now.getDate() + 1);
    if (d.toDateString() === t.toDateString()) return 'mañana ' + hm(d);
    return d.toLocaleDateString('es-MX', { weekday: 'short', day: 'numeric', month: 'short' }).replace(/[.,]/g, '') + ' ' + hm(d);
  }
  function rel(ts) {
    if (!ts) return '';
    const m = Math.round((Date.now() - Date.parse(ts)) / 60000);
    if (m < 1) return 'ahora';
    if (m < 60) return `hace ${m} min`;
    const h = Math.round(m / 60); if (h < 48) return `hace ${h} h`;
    return `hace ${Math.round(h / 24)} d`;
  }
  const plural = (n, one, many) => `${n} ${n === 1 ? one : many}`;
  const isMock = () => MODE === 'mock' || (data && data.source === 'mock');
  const roles = () => (window.Office && window.Office.ROLES) || {};
  const person = (id) => (roles()[id] && roles()[id].person) || id;

  // ---------------------------------------------------------------- characters (live mode)
  function deriveCharacters(d) {
    const now = Date.now();
    const out = {};
    for (const p of ['triage', 'autoimpl']) {
      const act = (d.active || []).find((a) => a.pipeline === p);
      const lastRun = d.events.find((e) => e.pipeline === p && e.kind === 'run');
      const verb = p === 'triage' ? 'investigando' : 'programando';
      if (act) out[p] = { state: 'working', text: `${act.key} · ${verb}` };
      else if (lastRun && now - Date.parse(lastRun.ts) < 15 * 60000) {
        out[p] = { state: lastRun.status === 'fail' ? 'failed' : 'success', text: `${lastRun.key} · ${lastRun.status === 'fail' ? 'falló' : (lastRun.label || 'listo').toLowerCase()}` };
      } else if (lastRun) out[p] = { state: 'idle', text: `${lastRun.key} · ${rel(lastRun.ts)}` };
      else out[p] = { state: 'idle', text: 'sin ejecuciones' };
    }
    if (d.cycleRunning && out.triage.state === 'idle') out.triage = { state: 'working', text: 'revisando Jira' };
    const live = d.live || { sessions: [], activeAgents: [], activeSkills: [], recentAgentStops: [] };
    const bare = (n) => String(n || '').replace(/^\//, '').split(':').pop();
    const skill = (re) => (live.activeSkills || []).find((x) => re.test(bare(x.skill)));
    const tri = skill(/^stratis-triage$/);
    if (tri && out.triage.state !== 'working') out.triage = { state: 'working', text: `investigando · sesión ${tri.session}` };
    const imp = skill(/^stratis-(autoimpl|spec-impl)$/);
    if (imp && out.autoimpl.state !== 'working') out.autoimpl = { state: 'working', text: `programando · sesión ${imp.session}` };
    const recent = [...(d.specs || [])].filter((s) => s.mtime).sort((a, b) => Date.parse(b.mtime) - Date.parse(a.mtime))[0];
    const spec = skill(/^stratis-(spec|generate-task|sprint)$/);
    if (spec) out.specwriter = { state: 'working', text: `escribiendo · sesión ${spec.session}` };
    else if (recent && now - Date.parse(recent.mtime) < 20 * 60000) out.specwriter = { state: 'working', text: `${recent.key} · escribiendo` };
    else if (recent && now - Date.parse(recent.mtime) < 2 * 3600000) out.specwriter = { state: 'success', text: `${recent.key} · guardado` };
    else out.specwriter = { state: 'idle', text: recent ? `${recent.key} · ${rel(recent.mtime)}` : 'sin planes' };
    for (const who of ['investigator', 'reviewer']) {
      const re = new RegExp('stratis-' + who, 'i');
      const act = (live.activeAgents || []).find((a) => re.test(a.agent));
      const done = (live.recentAgentStops || []).filter((a) => re.test(a.agent)).sort((a, b) => Date.parse(b.at) - Date.parse(a.at))[0];
      if (act) out[who] = { state: 'working', text: who === 'investigator' ? 'investigando' : 'revisando' };
      else if (done && now - Date.parse(done.at) < 4 * 60000) out[who] = { state: 'success', text: 'listo' };
      else out[who] = { state: 'idle', text: done ? `último: ${rel(done.at)}` : 'en espera' };
    }
    const ses = (live.sessions || []).find((x) => x.alive && x.kind === 'interactive' && x.last && now - Date.parse(x.last) < 10 * 60000);
    out.ceo = { inSession: !!ses, text: ses ? 'en sesión' : '' };
    return out;
  }
  // Console threads override the data-driven state of the character that runs them.
  let lastStates = {};
  function applyCharacters(states) { lastStates = states || {}; applyAll(); }
  function applyAll() {
    if (!window.Office) return;
    const merged = {};
    for (const [id, r] of Object.entries(window.Office.ROLES)) if (r.skill) merged[id] = { state: 'idle', text: r.does || '' };
    Object.assign(merged, lastStates);
    // Karen working on her own (daily at 08:00, meeting prep): myday's working marker.
    const md = myday();
    if (md && md.working) merged.planner = { state: 'working', text: md.working.what };
    Object.assign(merged, window.OfficeConsole ? window.OfficeConsole.characterStates() : {});
    for (const [id, s] of Object.entries(merged)) {
      if (id === 'ceo') { if (window.Office.setCeo) window.Office.setCeo(s); continue; }
      window.Office.setState(id, s.state, s.text);
    }
  }

  // ---------------------------------------------------------------- sprint scope
  const sprintOn = () => !!(data && data.sprint && data.sprint.state === 'ok');
  function inScope(x) {
    if (!sprintOn() || scopeMode === 'todo') return true;
    return scopeMode === 'actual' ? x.scope === 'actual' : x.scope === 'actual' || x.scope === 'anterior' || x.scope === 'fix';
  }
  const allTickets = () => (data ? data.tickets || [] : []);
  const allSpecs = () => (data ? data.specs || [] : []);
  const consoleThreads = () => (window.OfficeConsole && window.OfficeConsole.threads ? window.OfficeConsole.threads() : []);
  const eventsFor = (key) => (data ? data.events.filter((e) => e.key === key) : []);
  const myday = () => (window.OfficeMyDay && window.OfficeMyDay.state ? window.OfficeMyDay.state() : null);

  // ---------------------------------------------------------------- work items: ticket + plan = one journey
  function workItems() {
    const map = new Map();
    for (const t of allTickets()) map.set(t.key, { key: t.key, t, s: null });
    for (const s of allSpecs()) {
      const k = s.jira || s.key;
      if (!/^SED-\d+$/.test(k || '')) continue;
      const it = map.get(k) || { key: k, t: null, s: null };
      if (!it.s || Date.parse(s.mtime) > Date.parse(it.s.mtime)) it.s = s;
      map.set(k, it);
    }
    return [...map.values()].map(classify);
  }
  const DONE_JIRA = /finaliz|done|cerrad|terminad/i;
  // Jira says it is already with QA (or on its way): nothing left for the developer but waiting.
  const QA_JIRA = /prueba|testing|ready to deploy|ready for/i;
  function classify(it) {
    const t = it.t; const s = it.s; const key = it.key;
    const base = {
      ...it, summary: String((t && t.summary) || (s && s.title) || '').replace(/^\[[^\]]+\]\s*-?\s*/, ''), scope: (t && t.scope) || (s && s.scope) || null,
      ts: [t && t.ts, s && s.mtime].filter(Boolean).sort().pop() || null,
      jiraStatus: (t && t.jiraStatus) || (s && s.jiraStatus) || null, type: (t && t.type) || null, repo: (t && t.repo) || (s && s.discipline) || null,
    };
    const set = (o) => Object.assign(base, { fail: false, action: null, prio: 9, chars: 'triage', ...o });
    const active = data && (data.active || []).find((a) => a.key === key);
    if ((t && t.jiraDone) || (base.jiraStatus && DONE_JIRA.test(base.jiraStatus)) || (s && s.status === 'Obsolete')) {
      return set({ group: 'terminado', cur: 6, text: s && s.status === 'Obsolete' ? 'El plan quedó obsoleto.' : 'Terminado.' });
    }
    if (active) {
      return active.pipeline === 'triage'
        ? set({ group: 'solos', cur: 1, text: 'Nora lo está investigando ahora.' })
        : set({ group: 'solos', cur: 4, text: 'Bruno lo está programando ahora.', chars: 'autoimpl' });
    }
    if (t && t.phase === 'fallido') {
      return /triage/.test(t.stage || '')
        ? set({ group: 'tuyo', cur: 1, fail: true, prio: 0, title: 'La investigación de un ticket falló', text: 'La investigación automática no terminó.', action: { label: 'Investigar de nuevo', act: 'console', arg: 'triage:' + key } })
        : set({ group: 'tuyo', cur: 4, fail: true, prio: 0, chars: 'autoimpl', title: 'Un ticket no se pudo programar solo', text: 'Bruno intentó programarlo, pero no pasó las pruebas o el build. No se subió nada.', action: { label: 'Ver qué pasó', act: 'open', arg: key } });
    }
    if (base.jiraStatus && QA_JIRA.test(base.jiraStatus) && !(t && t.phase === 'pr')) {
      return set({ group: 'esperando', cur: 5, text: `Está con QA (en Jira: ${base.jiraStatus}).` });
    }
    if (t && t.phase === 'pr') {
      return set({ group: 'tuyo', cur: 5, prio: 1, chars: 'autoimpl', title: 'Una rama está lista para PR', text: 'El código está listo en una rama: copia el texto y abre el PR.', action: { label: 'Copiar texto del PR', act: 'pr', arg: key } });
    }
    if (s) {
      if (s.status === 'Draft') return set({ group: 'tuyo', cur: 3, prio: 3, chars: 'specwriter', title: 'Un plan espera tu aprobación', text: 'El plan está en borrador: revísalo y apruébalo con Sofía.', action: { label: 'Revisar el plan', act: 'console', arg: 'specwriter:' + key } });
      if (s.status === 'Approved' || s.status === 'In review') {
        const v = s.validation; const c = s.criteria;
        const half = (v && v.warn + v.fail > 0) || (c && c.done > 0 && c.done < c.total);
        return set({ group: 'tuyo', cur: 4, prio: 4, chars: 'specwriter', title: half ? 'Una programación va a medias' : 'Un plan aprobado espera programarse',
          text: half ? `La programación va a medias (${s.progress}).` : 'El plan está aprobado: falta programarlo.',
          action: { label: half ? 'Seguir con Leo' : 'Programar con Leo', act: 'console', arg: 'implementer:' + key } });
      }
      if (s.status === 'Implemented') return set({ group: 'esperando', cur: 5, text: `El código está listo; falta la revisión y las pruebas${base.jiraStatus ? ` (en Jira: ${base.jiraStatus})` : ''}.` });
    }
    if (t) {
      if (t.phase === 'implementado') return set({ group: 'esperando', cur: 5, chars: 'autoimpl', text: 'El código está listo; falta la revisión y las pruebas.' });
      if (t.phase === 'resuelto') return set({ group: 'tuyo', cur: 3, prio: 2, title: 'Ya respondieron las dudas de un ticket', text: 'Ya respondieron las dudas: falta escribir el plan.', action: { label: 'Escribir el plan', act: 'console', arg: 'sprint:' + key } });
      if (t.phase === 'sinfront') return set({ group: 'sinfront', cur: 1, text: 'No toca ningún frontend: Nora no lo investigó.' });
      if (t.phase === 'triado') return set({ group: 'esperando', cur: 2, text: 'Nora dejó dudas a quien lo reportó; aún no responden.' });
      if (t.phase === 'nuevo') return set({ group: 'recien', cur: 1, text: 'Nora lo investiga en su próxima ronda.' });
    }
    return set({ group: 'recien', cur: 1, text: 'Todavía no tiene avance.' });
  }
  const journey = (w) => `<div class="journey" role="img" aria-label="Paso ${Math.min(w.cur + 1, 6)} de 6: ${esc(STEPS[Math.min(w.cur, 5)])}">${STEPS.map((_, i) => `<i class="${i < w.cur ? 'done' : i === w.cur ? (w.fail ? 'fail' : 'cur') : ''}"></i>`).join('')}</div>`;
  const stepLabel = (w) => (w.cur >= 6 ? 'Terminado' : `Paso ${w.cur + 1} · ${STEPS[w.cur]}`);

  // ---------------------------------------------------------------- Hoy
  function nextItems() {
    const out = [];
    const day = Date.now() - 24 * 3600000;
    for (const e of (data ? data.events : []).filter((x) => x.kind === 'note' && x.status === 'fail' && !x.key && Date.parse(x.ts) > day).slice(0, 1)) {
      out.push({ tone: 'fail', title: e.label, text: e.detail || 'Revisa la automatización en Equipo.', action: { label: 'Ver en Equipo', act: 'view', arg: 'equipo' }, chars: e.pipeline });
    }
    for (const t of consoleThreads().filter((x) => x.status === 'waiting')) {
      out.push({ tone: 'accent', title: `${person(t.char)} te hizo una pregunta`, text: t.arg ? `Sobre: ${t.arg}` : 'Está esperando tu respuesta.', action: { label: 'Responder', act: 'console', arg: t.char }, chars: t.char });
    }
    const mine = workItems().filter((w) => w.group === 'tuyo' && (inScope(w) || w.fail || w.cur === 5)).sort((a, b) => a.prio - b.prio || String(b.ts).localeCompare(String(a.ts)));
    for (const w of mine) out.push({ tone: w.fail ? 'fail' : 'accent', title: w.title, text: `${w.summary ? `“${w.summary}”. ` : ''}${w.text}`, action: w.action, key: w.key, chars: w.chars });
    const md = myday();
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
  function greeting() {
    const h = new Date().getHours();
    return h < 12 ? 'Buenos días, Adrian' : h < 19 ? 'Buenas tardes, Adrian' : 'Buenas noches, Adrian';
  }
  function sprintDay() {
    const sp = data && data.sprint && data.sprint.current;
    if (!sp || !sp.start || !sp.end) return '';
    const name = (/Sprint\s*\d+/i.exec(sp.name || '') || [sp.name])[0];
    const workdays = (a, b) => { let n = 0; for (let d = new Date(a); d <= b; d.setDate(d.getDate() + 1)) if (d.getDay() % 6) n++; return n; };
    const a = new Date(sp.start); const b = new Date(sp.end); const now = new Date();
    return `${name}, día ${Math.min(workdays(a, now), workdays(a, b))} de ${workdays(a, b)}`;
  }
  function renderHoy() {
    $('#hoy-hello').textContent = greeting();
    const date = new Date().toLocaleDateString('es-MX', { weekday: 'long', day: 'numeric', month: 'long' });
    $('#hoy-sub').textContent = [date.charAt(0).toUpperCase() + date.slice(1), sprintDay()].filter(Boolean).join(' · ');
    const items = nextItems();
    const shown = items.slice(0, 3);
    $('#next-hint').textContent = items.length > 1 ? `${items.length} cosas, de la más urgente a la menos` : '';
    $('#next').innerHTML = shown.length ? shown.map((it) => `<article class="p-card" data-chars="${esc(it.chars || '')}">
        <div class="p-card-h"><i class="dot ${it.tone}"></i><strong>${esc(it.title)}</strong></div>
        <p>${esc(it.text)}</p>
        <div class="p-card-a">${it.action ? `<button type="button" class="btn${it.tone === 'quiet' ? ' ghost' : ''}" data-act="${esc(it.action.act)}" data-arg="${esc(it.action.arg)}">${esc(it.action.label)}</button>` : ''}${it.key ? `<span class="p-key">${esc(it.key)}</span>` : ''}</div>
      </article>`).join('') + (items.length > 3 ? `<button type="button" class="p-more-link" data-act="view" data-arg="trabajo">Ver todo lo tuyo en Trabajo (${items.length}) →</button>` : '')
      : '<div class="p-empty">Nada urgente por ahora. Puedes revisar <button type="button" class="link" data-act="view" data-arg="trabajo">Trabajo</button> o pedirle algo al <button type="button" class="link" data-act="view" data-arg="equipo">Equipo</button>.</div>';
    const n = items.length;
    $('#n-hoy').textContent = n ? String(n) : '';
  }

  // ---------------------------------------------------------------- Trabajo
  function renderScope() {
    const on = sprintOn();
    $('#scope-seg').innerHTML = on
      ? SCOPES.map(([id, l]) => `<button type="button" data-act="scope" data-arg="${id}" aria-pressed="${scopeMode === id}">${l}</button>`).join('')
      : '<span class="p-seg-off">Sin datos de sprint: se muestra todo</span>';
  }
  function renderWork() {
    renderScope();
    const q = query.trim().toLowerCase();
    const items = workItems().filter((w) => inScope(w) && (!q || `${w.key} ${w.summary}`.toLowerCase().includes(q)));
    const mine = items.filter((w) => w.group === 'tuyo').length;
    $('#n-trabajo').textContent = mine ? String(mine) : '';
    if (openKey) { renderDetail(); return; }
    $('#work-detail').hidden = true; $('#work-list').hidden = false;
    const html = GROUPS.map((g) => {
      const rows = items.filter((w) => w.group === g.id).sort((a, b) => a.prio - b.prio || String(b.ts).localeCompare(String(a.ts)));
      if (!rows.length) return '';
      const folded = g.fold != null && !unfolded.has(g.id) && !q;
      const head = `<h2 class="p-h2">${esc(g.title)} <span class="p-count">· ${rows.length}</span></h2>`;
      if (folded) {
        return `<section class="p-sec"><button type="button" class="p-fold" data-act="unfold" data-arg="${g.id}" aria-expanded="false">
          <span><strong>${esc(g.title)} · ${rows.length}</strong>${g.fold ? `<span>${esc(g.fold)}</span>` : ''}</span><span class="p-fold-v">ver</span></button></section>`;
      }
      const big = g.id === 'tuyo';
      return `<section class="p-sec">${g.fold != null ? `<button type="button" class="p-fold-h" data-act="unfold" data-arg="${g.id}" aria-expanded="true">${head}<span class="p-fold-v">ocultar</span></button>` : head}
        ${rows.map((w) => `<button type="button" class="p-work${big ? ' big' : ''}" data-act="open" data-arg="${esc(w.key)}" data-chars="${esc(w.chars)}" data-key="${esc(w.key)}">
          <span class="p-work-h"><strong>${esc(w.summary || 'Sin título (solo en los registros)')}</strong><span class="p-key">${esc(w.key)}</span></span>
          ${big ? journey(w) : ''}
          <span class="p-work-t"><b class="${w.fail ? 'fail' : big ? 'accent' : ''}">${esc(stepLabel(w))}</b> — ${esc(w.text)}</span>
        </button>`).join('')}</section>`;
    }).join('');
    $('#work-groups').innerHTML = html || `<p class="p-empty">${q ? 'Ningún ticket coincide con la búsqueda.' : 'No hay tickets en este alcance.'}</p>`;
  }
  function renderDetail() {
    const w = workItems().find((x) => x.key === openKey);
    $('#work-list').hidden = true; $('#work-detail').hidden = false;
    if (!w) { $('#work-detail').innerHTML = `<button type="button" class="p-back" data-act="close-detail">‹ Trabajo</button><p class="p-empty">No encontré ${esc(openKey)}.</p>`; return; }
    const s = w.s; const t = w.t;
    const tone = w.fail ? 'fail' : w.group === 'tuyo' ? 'accent' : 'quiet';
    const meta = [w.key, w.type, w.repo, w.scope === 'actual' ? 'sprint actual' : w.scope === 'anterior' ? 'sprint anterior' : w.scope === 'fix' ? 'fix del backlog' : null, w.jiraStatus ? `Jira: ${w.jiraStatus}` : null].filter(Boolean).join(' · ');
    const acts = [];
    if (w.action && w.action.act !== 'open') acts.push(`<button type="button" class="btn" data-act="${esc(w.action.act)}" data-arg="${esc(w.action.arg)}">${esc(w.action.label)}</button>`);
    if (w.fail && w.cur === 4) acts.push(`<button type="button" class="btn" data-act="console" data-arg="implementer:${esc(w.key)}">Hacerlo con Leo</button>`);
    if (w.cur === 5 && t && t.branch) acts.push(`<span class="p-note">Rama: <code>${esc(t.branch)}</code></span>`);
    const status = w.group === 'terminado' ? 'Este ticket ya terminó su recorrido.' : w.text;
    const steps = STEPS.map((name, i) => {
      const st = i < w.cur ? 'done' : i === w.cur ? (w.fail ? 'fail' : 'cur') : '';
      const byNora = t && ((t.labels || []).includes('ia-triage') || (t.stages || []).some((x) => /triado|seguimiento/.test(x)));
      let txt = i < w.cur ? (i === 1 && !byNora ? 'Se analizó el ticket.' : STEP_DONE[i]) : i === w.cur ? w.text : STEP_LATER[i];
      if (i === 3 && s && i <= w.cur) txt = `${i < w.cur ? 'Plan escrito' : 'Plan'}: “${s.title || s.folder}”. <button type="button" class="link" data-act="plan">${planOpen ? 'Ocultar resumen' : 'Leer resumen'}</button>`;
      else txt = esc(txt);
      const extra = i === 3 && s && planOpen ? `<div class="p-plan">
          ${s.objective ? `<p><b>Objetivo:</b> ${esc(s.objective)}</p>` : ''}
          ${s.expected ? `<p><b>Resultado esperado:</b> ${esc(s.expected)}</p>` : ''}
          <p><b>Criterios:</b> ${s.criteria ? `${s.criteria.done} de ${s.criteria.total} cumplidos` : 'sin lista de criterios'} · <b>Validación:</b> ${s.validation ? `${s.validation.ok} ✓ · ${s.validation.warn} ⚠ · ${s.validation.fail} ✗ (${esc(s.validation.date)})` : 'sin validar'}</p>
          <p class="p-note">Archivo: <code>${esc(s.path)}</code></p></div>` : '';
      return `<li class="${st}"><span class="p-step-dot">${st === 'done' ? '✓' : st === 'fail' ? '!' : ''}</span><div><strong>${esc(name)}</strong><p>${txt}</p>${extra}</div></li>`;
    }).join('');
    const evs = eventsFor(w.key).slice(0, 8);
    const jira = data && data.jiraUrl ? `${data.jiraUrl}/browse/${encodeURIComponent(w.key)}` : null;
    $('#work-detail').innerHTML = `<button type="button" class="p-back" data-act="close-detail">‹ Trabajo</button>
      <div class="p-title"><span class="p-key">${esc(meta)}</span><h1>${esc(w.summary || w.key)}</h1></div>
      <section class="p-status-box ${tone}" aria-label="Qué pasa ahora"><strong>${esc(w.cur >= 6 ? 'Terminado' : (w.fail ? 'Se detuvo en el ' : 'Va en el ') + `paso ${w.cur + 1}: ${STEPS[w.cur].toLowerCase()}`)}</strong><p>${esc(status)}</p>${acts.length ? `<div class="p-card-a">${acts.join('')}</div>` : ''}</section>
      <section class="p-sec"><h2 class="p-h2">Su recorrido</h2><ol class="p-steps">${steps}</ol></section>
      ${evs.length ? `<section class="p-sec"><h2 class="p-h2">Lo que ha pasado</h2><ul class="p-feed">${evs.map((e) => `<li><time>${esc(fmtTime(e.ts))}</time><span><b>${esc(e.pipeline === 'triage' ? 'Nora' : e.pipeline === 'autoimpl' ? 'Bruno' : '')}</b> ${esc(e.label)}${e.detail ? ` · ${esc(e.detail)}` : ''}</span></li>`).join('')}</ul></section>` : ''}
      <div class="p-links">${jira ? `<a class="btn ghost" href="${esc(jira)}" target="_blank" rel="noopener">Abrir en Jira</a>` : ''}<button type="button" class="btn ghost" data-act="console" data-arg="hours:${esc(w.key)}">Registrar horas</button>${w.group !== 'terminado' ? `<button type="button" class="btn ghost" data-act="console" data-arg="specwriter:${esc(w.key)}">Hablar con Sofía</button>` : ''}</div>`;
  }

  // ---------------------------------------------------------------- Equipo
  function renderTeam() {
    const a = data && data.automation;
    const md = myday();
    const canAct = window.OfficeConsole && window.OfficeConsole.hasToken();
    const noTok = 'Abre la URL con el token que imprime el servidor (…/?k=…) para usar este interruptor.';
    const tr = a ? a.triage : null; const ai = a ? a.autoimpl : null;
    const triOn = tr && tr.state !== 'Disabled' && tr.state !== 'sin registrar';
    const sch = (tr && tr.schedule) || {};
    const rows = [
      { id: 'triage', who: 'Nora', does: 'investiga los tickets nuevos', tech: 'tarea \\Stratis\\Stratis Triage · /stratis-triage', on: !!triOn, missing: tr && tr.state === 'sin registrar',
        sub: tr ? (triOn ? `Solo tickets que tocan un frontend. Cada ${sch.intervalMin || 10} min, de ${sch.startHour ?? 8} a ${sch.endHour ?? 18} h. Próxima ronda: ${fmtNext(tr.next)}.` : tr.state === 'sin registrar' ? 'No está programada en esta PC.' : 'En pausa: no revisa tickets nuevos.') : 'Sin datos.' },
      { id: 'autoimpl', who: 'Bruno', does: 'programa solo los tickets chicos', tech: 'Invoke-AutoImpl.ps1 · stratis-autoimpl', on: !!(ai && ai.enabled),
        sub: ai && ai.enabled ? (triOn ? 'Fixes y tickets pequeños, después de cada ronda de Nora. Deja la rama lista; tú abres el PR.' : 'Activo, pero solo trabaja cuando Nora está activa.') : 'En pausa: no programa nada solo.' },
      { id: 'myday', who: 'Karen', does: 'organiza tu día', tech: 'tarea \\Stratis\\Mi dia · myday/cli.mjs tick', on: !!(md && !md.paused), missing: md && md.task && md.task.state === 'sin registrar',
        sub: md ? (md.paused ? 'En pausa: no escribe el daily ni registra horas sola.' : 'Daily a las 8:00, reuniones 1 h antes y horas en Tempo a las 17:00.') : 'Cargando…' },
    ];
    $('#team-auto').innerHTML = rows.map((r) => {
      const asking = confirmAsk && confirmAsk.target === r.id && confirmAsk.until > Date.now();
      const ctrl = autoBusy === r.id ? '<span class="p-note">Aplicando…</span>'
        : asking ? `<span class="p-ask">${r.on ? `¿Pausar a ${r.who}?` : `¿Activar a ${r.who}?`}<button type="button" class="btn" data-act="autodo" data-arg="${r.id}:${r.on ? 'pause' : 'resume'}">Sí</button><button type="button" class="btn ghost" data-act="autono">No</button></span>`
          : r.missing ? '<span class="p-note">sin programar</span>'
            : `<button type="button" class="p-switch" role="switch" aria-checked="${r.on}" aria-label="${esc(r.who)} ${r.on ? 'activa' : 'en pausa'}" data-act="autoask" data-arg="${r.id}" ${canAct ? '' : `disabled title="${esc(noTok)}"`}><span></span></button>`;
      return `<div class="p-row" data-chars="${r.id === 'myday' ? 'planner' : r.id}"><div><strong>${esc(r.who)} · ${esc(r.does)}</strong><span>${esc(r.sub)}</span><code class="p-tech">${esc(r.tech)}</code>${autoError[r.id] ? `<span class="p-err">${esc(autoError[r.id])}</span>` : ''}</div>${ctrl}</div>`;
    }).join('');

    const order = ['planner', 'sprint', 'specwriter', 'implementer', 'taskwriter', 'ecosystem', 'triage', 'hours', 'qamatrix', 'qaauto'];
    const threads = consoleThreads();
    const R = roles();
    $('#team-ask').innerHTML = order.filter((id) => R[id] && R[id].ask).map((id) => {
      const t = threads.filter((x) => x.char === id).sort((a, b) => String(b.updated).localeCompare(String(a.updated)))[0];
      const pill = t && t.status === 'waiting' ? '<span class="p-pill accent">te pregunta algo</span>' : t && t.status === 'thinking' ? '<span class="p-pill">trabajando</span>' : '';
      // A small technical hint: the skill it runs (Karen is not a skill: claude -p with read-only tools).
      const tech = R[id].skill === 'karen' ? 'claude -p · solo lectura (sin skill)' : `/${R[id].skill}`;
      return `<button type="button" class="p-row ask" data-act="console" data-arg="${id}" data-chars="${id}" title="Ejecuta ${esc(tech)}"><span class="p-ask-t"><span>${esc(R[id].ask)}</span><code>${esc(tech)}</code></span>${pill}<span class="p-who">${esc(R[id].person)}</span></button>`;
    }).join('');
    const waiting = threads.filter((t) => t.status === 'waiting').length;
    $('#n-equipo').textContent = waiting ? String(waiting) : '';
    renderFeed();
  }
  // Only what the team did (no session start/stop noise), last two days.
  function renderFeed() {
    if (!data) return;
    const since = Date.now() - 2 * 24 * 3600000;
    const who = (e) => (e.pipeline === 'triage' ? 'Nora' : e.pipeline === 'autoimpl' ? 'Bruno' : /investigator/.test(e.label) ? 'Iris' : /reviewer/.test(e.label) ? 'Rafa' : '');
    const ev = data.events.filter((e) => Date.parse(e.ts) > since && !(e.pipeline === 'sesiones' && /^Sesión|en curso$/.test(e.label))).slice(0, 25);
    $('#feed').innerHTML = ev.length ? ev.map((e) => `<li class="${e.status === 'fail' ? 'fail' : ''}"><time>${esc(fmtTime(e.ts))}</time><span><b>${esc(who(e))}</b> ${esc(e.label.replace(/^Subagente stratis-\w+ /, ''))}${e.key ? ` · ${esc(e.key)}` : ''}</span></li>`).join('') : '<li class="p-empty">Sin actividad en los últimos dos días.</li>';
  }
  async function doAutomation(target, action) {
    confirmAsk = null; autoBusy = target; delete autoError[target]; renderTeam();
    try {
      if (target === 'myday') { await window.OfficeMyDay.setPaused(action === 'pause'); }
      else if (isMock()) { window.OfficeMock.setAutomation(target, action); window.OfficeMock.refresh(); }
      else { const r = await window.OfficeConsole.post('api/automation', { target, action }); if (r.automation) data.automation = r.automation; }
      const name = target === 'triage' ? 'Nora' : target === 'autoimpl' ? 'Bruno' : 'Karen';
      toast(action === 'pause' ? `${name} está en pausa` : `${name} está activa de nuevo`);
    } catch (e) { autoError[target] = 'No se pudo aplicar: ' + e.message; }
    autoBusy = null;
    renderTeam(); renderStatus();
  }

  // ---------------------------------------------------------------- status line (footer)
  function renderStatus() {
    if (!data) return;
    const tr = data.automation && data.automation.triage;
    let tone = 'ok'; let text = 'Todo en orden';
    if (isMock()) { tone = 'warn'; text = 'Datos de ejemplo (sin servidor)'; }
    else if (stale) { tone = 'fail'; text = 'Sin conexión con el servidor'; }
    else if (data.jira && data.jira.state !== 'ok') { tone = 'fail'; text = 'Jira sin conexión'; }
    else if (tr && tr.state === 'Disabled') { tone = 'warn'; text = 'Nora está en pausa'; }
    else if (data.cycleRunning) text = 'Nora está revisando Jira ahora';
    else if (tr && tr.next) text = `Todo en orden · Nora revisa tickets ${fmtNext(tr.next)}`;
    $('#status-dot').className = tone;
    $('#status-text').textContent = text;
    const sp = data.sprint;
    const alive = data.live ? (data.live.sessions || []).filter((x) => x.alive).length : 0;
    const today = new Date(); const ymd = `${today.getFullYear()}-${String(today.getMonth() + 1).padStart(2, '0')}-${String(today.getDate()).padStart(2, '0')}`;
    const used = data.daily && data.daily.date === ymd ? data.daily.count || 0 : 0;
    const rows = [
      ['Jira', data.jira && data.jira.state === 'ok' ? `conectado · ${fmtTime(data.jira.at)}` : `sin conexión (${data.jira ? data.jira.reason || 'sin datos' : '—'})`],
      ['Sprint', sp && sp.state === 'ok' && sp.current ? sp.current.name : 'sin datos'],
      ['Sesiones de Claude', plural(alive, 'activa', 'activas')],
      ['Tickets automáticos hoy', data.automation ? `${used} de ${data.automation.dailyCap}` : '—'],
      ['Actualizado', fmtTime(data.generatedAt)],
    ];
    $('#status-list').innerHTML = rows.map(([k, v]) => `<dt>${esc(k)}</dt><dd>${esc(v)}</dd>`).join('');
  }

  // ---------------------------------------------------------------- actions
  function toast(msg) {
    const t = $('#toast'); t.textContent = msg; t.hidden = false;
    clearTimeout(toast.timer); toast.timer = setTimeout(() => { t.hidden = true; }, 2600);
  }
  async function copyPr(key) {
    let pr = null;
    try {
      if (isMock()) pr = window.OfficeMock.prText(key);
      else {
        const r = await fetch('api/pr?key=' + encodeURIComponent(key), { cache: 'no-store' });
        const j = await r.json().catch(() => ({}));
        if (!r.ok) throw new Error(j.error || 'Error ' + r.status);
        pr = j;
      }
    } catch (e) { toast('No hay texto de PR: ' + e.message); return; }
    const text = `${pr.title}\n\n${pr.description || ''}`;
    try {
      if (!navigator.clipboard || !window.isSecureContext) throw new Error('sin portapapeles');
      await navigator.clipboard.writeText(text);
      toast(`Texto del PR de ${key} copiado`);
    } catch (e) {
      $('#pr-dialog-h').textContent = `Texto del PR · ${key}`;
      $('#pr-title').value = pr.title; $('#pr-body').value = pr.description || '';
      const dlg = $('#pr-dialog');
      if (dlg.showModal) dlg.showModal(); else dlg.setAttribute('open', '');
      $('#pr-body').focus(); $('#pr-body').select();
    }
  }
  // Talking to someone opens the chat sheet over the panel.
  function openConsole(char, arg) {
    if (!window.OfficeConsole || !window.OfficeConsole.isRunnable(char)) return;
    if ($('#app').classList.contains('collapsed')) setCollapsed(false);
    $('#chat-sheet').hidden = false;
    window.OfficeConsole.select(char, arg);
  }
  function closeChat() { $('#chat-sheet').hidden = true; }
  function runAction(act, arg) {
    switch (act) {
      case 'view': showView(arg); break;
      case 'open': openKey = arg; planOpen = false; showView('trabajo'); renderWork(); { const v = $('#views'); if (v) v.scrollTop = 0; } break;
      case 'close-detail': openKey = null; renderWork(); break;
      case 'plan': planOpen = !planOpen; renderWork(); break;
      case 'pr': copyPr(arg); break;
      case 'console': { const [char, key] = arg.split(':'); openConsole(char, key); break; }
      case 'meeting': showView('midia'); if (window.OfficeMyDay && window.OfficeMyDay.openMeeting) window.OfficeMyDay.openMeeting(Number(arg)); break;
      case 'scope': scopeMode = arg; store.set('office.scope', scopeMode); renderAll(); break;
      case 'unfold': unfolded.has(arg) ? unfolded.delete(arg) : unfolded.add(arg); renderWork(); applySelection(); break;
      case 'autoask': confirmAsk = { target: arg, until: Date.now() + 6000 }; renderTeam();
        setTimeout(() => { if (confirmAsk && confirmAsk.until <= Date.now()) { confirmAsk = null; renderTeam(); } }, 6100); break;
      case 'autono': confirmAsk = null; renderTeam(); break;
      case 'autodo': { const [target, action] = arg.split(':'); doAutomation(target, action); break; }
      default: break;
    }
  }

  // ---------------------------------------------------------------- selection (click on a character)
  function applySelection() {
    document.querySelectorAll('.views [data-chars]').forEach((el) => {
      const on = selected && el.dataset.chars.split(' ').includes(selected);
      el.classList.toggle('hl', !!on);
    });
    const sel = $('#selection');
    if (selected && !(window.OfficeConsole && window.OfficeConsole.isRunnable(selected))) {
      const r = roles()[selected];
      sel.hidden = false;
      sel.innerHTML = `<b>${esc(r ? r.person : selected === 'ceo' ? 'Adrian' : selected)}</b>${r && r.does ? ` ${esc(r.does)}.` : ''} <button type="button" class="link" id="clear-sel">quitar</button>`;
    } else sel.hidden = true;
  }
  function setSelected(id) {
    selected = id || null;
    if (window.Office) window.Office.select(selected);
    applySelection();
  }

  // ---------------------------------------------------------------- render
  function renderAll() {
    if (!data) return;
    renderHoy(); renderWork(); renderTeam(); renderStatus();
    applySelection();
  }
  function render(d) {
    data = d;
    renderAll();
    if (window.Office) {
      const counts = { triaged: 0, implemented: 0, failed: 0 };
      allTickets().filter(inScope).forEach((t) => { if (t.phase === 'fallido') counts.failed++; else if (t.phase === 'pr' || t.phase === 'implementado') counts.implemented++; else if (t.phase !== 'nuevo') counts.triaged++; });
      window.Office.setBoard(counts);
      const byStatus = {};
      allSpecs().filter(inScope).forEach((s) => { const k = s.status || 'sin estado'; byStatus[k] = (byStatus[k] || 0) + 1; });
      if (window.Office.setBooks) window.Office.setBooks(byStatus);
      const last = d.counters.autoimpl;
      if (window.Office.setBuild) window.Office.setBuild(last.lastStatus === 'ok' ? 'ok' : last.lastStatus === 'fail' ? 'fail' : null);
    }
  }

  // ---------------------------------------------------------------- views + panel chrome
  function showView(name) {
    if (!VIEWS.includes(name)) name = 'hoy';
    if ($('#app').classList.contains('collapsed')) setCollapsed(false);
    const changed = view !== name;
    view = name; store.set('office.view', name);
    for (const v of VIEWS) {
      const on = v === name;
      $('#tab-' + v).setAttribute('aria-selected', String(on));
      $('#tab-' + v).tabIndex = on ? 0 : -1;
      $('#view-' + v).hidden = !on;
    }
    if (changed) { const vs = $('#views'); if (vs) vs.scrollTop = 0; }
    if (window.OfficeMyDay) window.OfficeMyDay.viewShown(name);
  }
  const PANEL_KEY = 'office.panelCollapsed';
  function setCollapsed(on) {
    $('#app').classList.toggle('collapsed', on);
    $('#panel-reopen').hidden = !on;
    store.set(PANEL_KEY, on ? '1' : '0');
    if (window.Office && window.Office.focusRoom && on) window.Office.focusRoom('all');
  }
  function showWelcome(on) {
    $('#welcome').hidden = !on;
    if (on) { $('#welcome').scrollTop = 0; $('#welcome-close').focus({ preventScroll: true }); } else store.set('office.welcomed', '1');
  }

  // Theme: follows prefers-color-scheme until the user picks one; the choice lives in localStorage.
  const SUN = '<svg viewBox="0 0 24 24" aria-hidden="true"><circle cx="12" cy="12" r="4"/><path d="M12 2v2M12 20v2M4.9 4.9l1.4 1.4M17.7 17.7l1.4 1.4M2 12h2M20 12h2M4.9 19.1l1.4-1.4M17.7 6.3l1.4-1.4"/></svg>';
  const MOON = '<svg viewBox="0 0 24 24" aria-hidden="true"><path d="M21 12.8A9 9 0 1 1 11.2 3a7 7 0 0 0 9.8 9.8z"/></svg>';
  const mq = window.matchMedia ? window.matchMedia('(prefers-color-scheme: dark)') : null;
  const currentTheme = () => document.documentElement.getAttribute('data-theme') || (mq && mq.matches ? 'dark' : 'light');
  function paintThemeButton() {
    const dark = currentTheme() === 'dark';
    const b = $('#theme-toggle');
    b.innerHTML = dark ? SUN : MOON;
    const label = dark ? 'Cambiar a tema claro' : 'Cambiar a tema oscuro';
    b.setAttribute('aria-label', label); b.title = label;
  }
  $('#theme-toggle').addEventListener('click', () => {
    const next = currentTheme() === 'dark' ? 'light' : 'dark';
    document.documentElement.setAttribute('data-theme', next);
    store.set('office.theme', next);
    paintThemeButton();
  });
  if (mq && mq.addEventListener) mq.addEventListener('change', paintThemeButton);
  paintThemeButton();

  // ---------------------------------------------------------------- events
  document.addEventListener('click', (e) => {
    if (e.target.closest('[data-chat-close]')) { closeChat(); return; }
    const a = e.target.closest('[data-act]');
    if (a && !a.disabled && a.closest('#panel')) { runAction(a.dataset.act, a.dataset.arg || ''); return; }
    const v = e.target.closest('[data-view]'); if (v) { showView(v.dataset.view); return; }
    if (e.target.id === 'clear-sel') setSelected(null);
  });
  document.addEventListener('keydown', (e) => {
    if (e.key !== 'Escape') return;
    if (!$('#welcome').hidden) showWelcome(false);
    else if (!$('#chat-sheet').hidden) closeChat();
  });
  $('.p-tabs').addEventListener('keydown', (e) => {
    if (e.key !== 'ArrowRight' && e.key !== 'ArrowLeft') return;
    const i = VIEWS.indexOf(view); const n = VIEWS[(i + (e.key === 'ArrowRight' ? 1 : VIEWS.length - 1)) % VIEWS.length];
    showView(n); $('#tab-' + n).focus(); e.preventDefault();
  });
  $('#search-toggle').addEventListener('click', () => {
    const row = $('#search-row'); row.hidden = !row.hidden;
    $('#search-toggle').setAttribute('aria-expanded', String(!row.hidden));
    if (!row.hidden) $('#ticket-search').focus(); else { query = ''; $('#ticket-search').value = ''; renderWork(); }
  });
  $('#ticket-search').addEventListener('input', (e) => { query = e.target.value; renderWork(); applySelection(); });
  $('#panel-collapse').addEventListener('click', () => setCollapsed(true));
  $('#help-open').addEventListener('click', () => showWelcome(true));
  $('#library-open').addEventListener('click', () => { if (window.OfficeLibrary) window.OfficeLibrary.open(); });
  $('#welcome-close').addEventListener('click', () => showWelcome(false));
  $('#panel-reopen').addEventListener('click', (e) => {
    const b = e.target.closest('[data-reopen]'); if (!b) return;
    setCollapsed(false); showView(b.dataset.reopen === 'last' ? view : b.dataset.reopen);
  });
  try { if (localStorage.getItem(PANEL_KEY) === '1') setCollapsed(true); } catch (e) { /* storage unavailable */ }

  // ---------------------------------------------------------------- boot
  const officeOk = window.Office && window.Office.init($('#office'));
  if (officeOk) window.Office.onSelect((id) => {
    selected = id; applySelection();
    if (id && window.OfficeConsole && window.OfficeConsole.isRunnable(id)) openConsole(id);
  });
  let consoleSig = '';
  window.OfficeApp = {
    showView, toast, openConsole, closeChat,
    refreshCharacters: applyAll,
    focusChar: (id) => { setSelected(id); },
    // console.js calls this after each threads refresh: update the lists only when something changed.
    consoleChanged: () => {
      const sig = consoleThreads().map((t) => t.id + t.status).join(',');
      if (sig === consoleSig || !data) return;
      consoleSig = sig; renderHoy(); renderTeam(); applySelection();
    },
    // myday.js calls this after each load (meetings feed "Lo siguiente"; Karen's switch lives in Equipo).
    mydayChanged: () => { applyAll(); if (data) { renderHoy(); renderTeam(); applySelection(); } },
  };
  showView(view);
  if (store.get('office.welcomed') !== '1') showWelcome(true);

  function startMock() {
    window.OfficeMock.simulator((d, states) => { render(d); applyCharacters(states); });
  }
  async function poll() {
    try {
      const r = await fetch('api/summary', { cache: 'no-store' });
      if (!r.ok) throw new Error('HTTP ' + r.status);
      const d = await r.json();
      stale = false; render(d); applyCharacters(deriveCharacters(d));
      return true;
    } catch (err) {
      stale = true;
      if (data) { renderStatus(); return true; }
      return false;
    }
  }
  if (MODE === 'mock') startMock();
  else poll().then((ok) => {
    if (!ok) { startMock(); return; }
    setInterval(poll, POLL_MS);
  });
})();
