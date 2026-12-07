/* Adrian's Office — Biblioteca: a game-style reader for public-domain books (Project Gutenberg).
   Opens from the bookshelf in the office or the panel's book button. Lists the catalog with your progress,
   searches Gutenberg, and saves the page you are on (server; this browser as a fallback). No AI. */
(function () {
  'use strict';
  const $ = (s, r) => (r || document).querySelector(s);
  const esc = (s) => String(s == null ? '' : s).replace(/[&<>"']/g, (c) => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' }[c]));
  const local = {
    get: (id) => { try { return Number(localStorage.getItem('office.lib.' + id)); } catch (e) { return NaN; } },
    set: (id, p) => { try { localStorage.setItem('office.lib.' + id, String(p)); } catch (e) { /* storage blocked */ } },
  };

  let shelf = null;        // GET api/library
  let book = null;         // { id, title, author, pages, page }
  let mode = 'shelf';      // 'shelf' | 'reader'
  let loading = '';        // message while a book downloads
  let error = '';
  let results = null; let searching = false; let query = '';
  let saveTimer = null; let lastFocus = null;

  const root = document.createElement('div');
  root.className = 'lib'; root.hidden = true;
  root.setAttribute('role', 'dialog'); root.setAttribute('aria-modal', 'true'); root.setAttribute('aria-label', 'Biblioteca');
  document.body.appendChild(root);

  const pct = (p) => (p && p.pages ? Math.round(((p.page + 1) / p.pages) * 100) : 0);
  const rel = (iso) => {
    if (!iso) return '';
    const d = Math.round((Date.now() - Date.parse(iso)) / 86400000);
    return d < 1 ? 'hoy' : d === 1 ? 'ayer' : `hace ${d} días`;
  };

  async function loadShelf() {
    try {
      const r = await fetch('api/library', { cache: 'no-store' });
      // An older server has no /api/library and answers with its plain-text 404.
      if (r.status === 404) throw new Error('el servidor del tablero es de una versión anterior. Reinícialo (Ctrl+C y node dashboard/server.mjs) y recarga.');
      shelf = await r.json(); error = '';
    } catch (e) { error = 'No se pudo leer la biblioteca: ' + e.message; }
    render();
  }
  async function openBook(id) {
    mode = 'reader'; book = null; error = '';
    const meta = [...((shelf && shelf.books) || []), ...((shelf && shelf.others) || []), ...(results || [])].find((b) => b.id === id);
    loading = meta && meta.ready ? 'Abriendo…' : 'Descargando de Project Gutenberg… (solo la primera vez; puede tardar un minuto)';
    render();
    try {
      const r = await fetch('api/library/book?id=' + id, { cache: 'no-store' });
      const j = await r.json();
      if (!r.ok) throw new Error(j.error || 'Error ' + r.status);
      const saved = local.get(id);
      if (!j.page && Number.isInteger(saved) && saved > 0) j.page = Math.min(saved, j.pages.length - 1);
      book = j; loading = '';
    } catch (e) { loading = ''; error = e.message; mode = 'shelf'; }
    render();
  }
  function go(delta) {
    if (!book) return;
    const next = Math.max(0, Math.min(book.pages.length - 1, book.page + delta));
    if (next === book.page) return;
    book.page = next; render(delta > 0 ? 'next' : 'prev'); save();
  }
  function jump(p) { if (!book) return; book.page = Math.max(0, Math.min(book.pages.length - 1, p)); render(); save(); }
  function save() {
    clearTimeout(saveTimer);
    const id = book.id; const page = book.page;
    local.set(id, page);
    saveTimer = setTimeout(async () => {
      try { if (window.OfficeConsole && window.OfficeConsole.hasToken()) await window.OfficeConsole.post('api/library/progress', { id, page }); }
      catch (e) { /* kept in this browser */ }
    }, 500);
  }
  async function doSearch(q) {
    query = q; searching = true; results = null; error = ''; render();
    try {
      const r = await fetch('api/library/search?q=' + encodeURIComponent(q), { cache: 'no-store' });
      const j = await r.json();
      if (!r.ok) throw new Error(j.error || 'Error ' + r.status);
      results = j.results;
    } catch (e) { error = e.message; }
    searching = false; render();
  }

  // ---------------------------------------------------------------- render
  const card = (b) => {
    const p = b.progress; const n = pct(p);
    return `<article class="lib-card">
      <div class="lib-spine" aria-hidden="true"></div>
      <div class="lib-card-b">
        <span class="lib-kind">${esc(b.kind || 'Libro')}</span>
        <strong>${esc(b.title)}</strong>
        <span class="lib-author">${esc(b.author)}${b.died ? ` · †${esc(b.died)}` : ''}</span>
        ${b.blurb ? `<p>${esc(b.blurb)}</p>` : ''}
        ${p ? `<div class="lib-prog" role="img" aria-label="${n}% leído"><i style="width:${n}%"></i></div><span class="lib-meta">Página ${p.page + 1} de ${p.pages} · ${n}% · ${esc(rel(p.at))}</span>` : `<span class="lib-meta">${b.ready ? 'Listo para leer' : 'Se descarga al abrirlo'}</span>`}
        <button type="button" class="btn" data-lib-open="${b.id}">${p ? 'Continuar' : 'Leer'}</button>
      </div></article>`;
  };
  function renderShelf() {
    const books = (shelf && shelf.books) || [];
    const reading = [...books, ...((shelf && shelf.others) || [])].filter((b) => b.progress && b.progress.page > 0 && pct(b.progress) < 100)
      .sort((a, b) => String(b.progress.at).localeCompare(String(a.progress.at)));
    return `<header class="lib-head"><div><h2>Biblioteca</h2><p>Libros y cuentos cortos de dominio público, para leer un rato.</p></div>
        <button type="button" class="lib-x" data-lib-close aria-label="Cerrar la biblioteca">✕</button></header>
      <div class="lib-body">
        ${error ? `<p class="lib-err">${esc(error)}</p>` : ''}
        ${reading.length ? `<section><h3>Sigue leyendo</h3><div class="lib-grid">${reading.slice(0, 3).map(card).join('')}</div></section>` : ''}
        <section><h3>En el librero</h3><div class="lib-grid">${books.length ? books.map(card).join('') : '<p class="lib-meta">Cargando…</p>'}</div></section>
        <section><h3>Buscar más en Project Gutenberg</h3>
          <form class="lib-search" data-lib-search><label class="sr-only" for="lib-q">Autor o título</label>
            <input id="lib-q" class="p-input" type="search" placeholder="Autor o título (en español)" value="${esc(query)}" minlength="3" required>
            <button type="submit" class="btn ghost"${searching ? ' disabled' : ''}>${searching ? 'Buscando…' : 'Buscar'}</button></form>
          <p class="lib-meta">${esc((shelf && shelf.rule) || '')} Gutenberg a veces tarda o no responde: si falla, intenta de nuevo.</p>
          ${results ? (results.length ? `<ul class="lib-results">${results.map((b) => `<li><div><strong>${esc(b.title)}</strong><span>${esc(b.author)}${b.died ? ` · †${esc(b.died)}` : ''}</span></div>
            ${b.publicDomainMx ? `<button type="button" class="btn ghost" data-lib-open="${b.id}">Leer</button>` : '<span class="lib-meta">Aún con derechos en México</span>'}</li>`).join('')}</ul>` : '<p class="lib-meta">Sin resultados en español.</p>') : ''}
        </section>
      </div>`;
  }
  function renderReader(anim) {
    if (!book) {
      return `<header class="lib-head"><div><h2>Biblioteca</h2></div><button type="button" class="lib-x" data-lib-close aria-label="Cerrar">✕</button></header>
        <div class="lib-body"><p class="lib-loading">${esc(loading)}</p></div>`;
    }
    const n = book.pages.length; const p = book.page;
    return `<header class="lib-head reader"><button type="button" class="p-back" data-lib-shelf>‹ Librero</button>
        <div class="lib-title"><strong>${esc(book.title)}</strong><span>${esc(book.author)}</span></div>
        <button type="button" class="lib-x" data-lib-close aria-label="Cerrar la biblioteca">✕</button></header>
      <div class="lib-page-wrap"><article class="lib-page ${anim || ''}" aria-live="polite">${book.pages[p].map((t) => `<p>${esc(t).replace(/_([^_]+)_/g, '<em>$1</em>')}</p>`).join('')}</article></div>
      <footer class="lib-foot">
        <button type="button" class="btn ghost" data-lib-go="-1" ${p === 0 ? 'disabled' : ''} aria-label="Página anterior">‹ Anterior</button>
        <div class="lib-where"><label for="lib-range">Página ${p + 1} de ${n} · ${Math.round(((p + 1) / n) * 100)}%</label>
          <input id="lib-range" type="range" min="1" max="${n}" value="${p + 1}"></div>
        <button type="button" class="btn" data-lib-go="1" ${p === n - 1 ? 'disabled' : ''} aria-label="Página siguiente">Siguiente ›</button>
      </footer>`;
  }
  function render(anim) {
    root.innerHTML = `<div class="lib-book">${mode === 'reader' ? renderReader(anim) : renderShelf()}</div>`;
  }

  // ---------------------------------------------------------------- open / close / events
  function open() {
    if (!root.hidden) return;
    lastFocus = document.activeElement;
    root.hidden = false; mode = book ? 'reader' : 'shelf'; render(); loadShelf();
    requestAnimationFrame(() => { const x = root.querySelector('[data-lib-close]'); if (x) x.focus(); });
  }
  function close() { root.hidden = true; if (mode === 'reader') loadShelf(); if (lastFocus && lastFocus.focus) lastFocus.focus(); }
  window.addEventListener('office:library', open);
  root.addEventListener('click', (e) => {
    if (e.target === root) { close(); return; }
    const t = e.target;
    if (t.closest('[data-lib-close]')) { close(); return; }
    if (t.closest('[data-lib-shelf]')) { mode = 'shelf'; loadShelf(); return; }
    const o = t.closest('[data-lib-open]'); if (o) { openBook(Number(o.dataset.libOpen)); return; }
    const g = t.closest('[data-lib-go]'); if (g) { go(Number(g.dataset.libGo)); }
  });
  root.addEventListener('submit', (e) => {
    if (!e.target.matches('[data-lib-search]')) return;
    e.preventDefault(); const q = ($('#lib-q', root).value || '').trim(); if (q.length >= 3) doSearch(q);
  });
  root.addEventListener('change', (e) => { if (e.target.id === 'lib-range') jump(Number(e.target.value) - 1); });
  document.addEventListener('keydown', (e) => {
    if (root.hidden) return;
    if (e.key === 'Escape') { e.preventDefault(); close(); return; }
    if (mode !== 'reader' || (e.target && /INPUT|TEXTAREA|SELECT/.test(e.target.tagName))) return;
    if (e.key === 'ArrowRight' || e.key === 'PageDown' || e.key === ' ') { e.preventDefault(); go(1); }
    if (e.key === 'ArrowLeft' || e.key === 'PageUp') { e.preventDefault(); go(-1); }
  });
  window.OfficeLibrary = { open };
})();
