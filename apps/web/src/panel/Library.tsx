// Biblioteca: a game-style reader for public-domain books (Project Gutenberg). Opens from the bookshelf in the office
// or the panel's book button. Lists the catalog with your progress, searches Gutenberg, and saves the page you are on
// (server; this browser as a fallback). No AI. Always mounted (hidden when closed) so the open book survives a close.
import type { JSX } from 'react';
import { useEffect, useRef, useState, type FormEvent } from 'react';
import type { Book, BookText, LibraryState } from '@office/core';
import { hasToken, post } from '../lib/util.ts';
import { useUi } from '../app/context.tsx';

const local = {
  get: (id: number): number => { try { return Number(localStorage.getItem('office.lib.' + id)); } catch { return NaN; } },
  set: (id: number, p: number): void => { try { localStorage.setItem('office.lib.' + id, String(p)); } catch { /* storage blocked */ } },
};
const pct = (p: Book['progress']): number => (p && p.pages ? Math.round(((p.page + 1) / p.pages) * 100) : 0);
const relDay = (iso: string | undefined): string => {
  if (!iso) return '';
  const d = Math.round((Date.now() - Date.parse(iso)) / 86400000);
  return d < 1 ? 'hoy' : d === 1 ? 'ayer' : `hace ${d} días`;
};
const esc = (s: string) => s.replace(/[&<>"']/g, (c) => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' }[c] as string));

export function Library() {
  const ui = useUi();
  const open = ui.libraryOpen;
  const [shelf, setShelf] = useState<LibraryState | null>(null);
  const [book, setBook] = useState<BookText | null>(null);
  const [mode, setMode] = useState<'shelf' | 'reader'>('shelf');
  const [loading, setLoading] = useState('');
  const [error, setError] = useState('');
  const [results, setResults] = useState<Book[] | null>(null);
  const [searching, setSearching] = useState(false);
  const [query, setQuery] = useState('');
  const [anim, setAnim] = useState('');
  const saveTimer = useRef<number | undefined>(undefined);
  const lastFocus = useRef<Element | null>(null);
  const root = useRef<HTMLDivElement>(null);

  async function loadShelf() {
    try {
      const r = await fetch('api/library', { cache: 'no-store' });
      // An older server has no /api/library and answers with its plain-text 404.
      if (r.status === 404) throw new Error('el servidor del tablero es de una versión anterior. Reinícialo y recarga.');
      setShelf(await r.json()); setError('');
    } catch (e) { setError('No se pudo leer la biblioteca: ' + (e as Error).message); }
  }
  async function openBook(id: number) {
    setMode('reader'); setBook(null); setError('');
    const meta = [...((shelf && shelf.books) || []), ...((shelf && shelf.others) || []), ...(results || [])].find((b) => b.id === id);
    setLoading(meta && meta.ready ? 'Abriendo…' : 'Descargando de Project Gutenberg… (solo la primera vez; puede tardar un minuto)');
    try {
      const r = await fetch('api/library/book?id=' + id, { cache: 'no-store' });
      const j = await r.json();
      if (!r.ok) throw new Error(j.error || 'Error ' + r.status);
      const saved = local.get(id);
      if (!j.page && Number.isInteger(saved) && saved > 0) j.page = Math.min(saved, j.pages.length - 1);
      setBook(j); setAnim(''); setLoading('');
    } catch (e) { setLoading(''); setError((e as Error).message); setMode('shelf'); }
  }
  function save(b: BookText) {
    window.clearTimeout(saveTimer.current);
    local.set(b.id, b.page);
    saveTimer.current = window.setTimeout(async () => {
      try { if (hasToken()) await post('api/library/progress', { id: b.id, page: b.page }); } catch { /* kept in this browser */ }
    }, 500);
  }
  function setPage(p: number, how = '') {
    if (!book) return;
    const next = Math.max(0, Math.min(book.pages.length - 1, p));
    if (next === book.page) return;
    const b = { ...book, page: next }; setBook(b); setAnim(how); save(b);
  }
  const go = (delta: number) => { if (book) setPage(book.page + delta, delta > 0 ? 'next' : 'prev'); };
  async function doSearch(q: string) {
    setSearching(true); setResults(null); setError('');
    try {
      const r = await fetch('api/library/search?q=' + encodeURIComponent(q), { cache: 'no-store' });
      const j = await r.json();
      if (!r.ok) throw new Error(j.error || 'Error ' + r.status);
      setResults(j.results);
    } catch (e) { setError((e as Error).message); }
    setSearching(false);
  }
  function close() {
    ui.setLibraryOpen(false);
    if (mode === 'reader') loadShelf();
    const f = lastFocus.current as HTMLElement | null; if (f && f.focus) f.focus();
  }

  // Open: back to the open book (if any), refresh the shelf, focus the close button.
  useEffect(() => {
    if (!open) return;
    lastFocus.current = document.activeElement;
    setMode(book ? 'reader' : 'shelf'); loadShelf();
    requestAnimationFrame(() => { const x = root.current && root.current.querySelector<HTMLElement>('[data-lib-close]'); if (x) x.focus(); });
  }, [open]);
  // Escape closes; arrows, PageUp/PageDown and space turn pages.
  useEffect(() => {
    if (!open) return;
    const f = (e: KeyboardEvent) => {
      if (e.key === 'Escape') { e.preventDefault(); close(); return; }
      const t = e.target as HTMLElement | null;
      if (mode !== 'reader' || (t && /INPUT|TEXTAREA|SELECT/.test(t.tagName))) return;
      if (e.key === 'ArrowRight' || e.key === 'PageDown' || e.key === ' ') { e.preventDefault(); go(1); }
      if (e.key === 'ArrowLeft' || e.key === 'PageUp') { e.preventDefault(); go(-1); }
    };
    document.addEventListener('keydown', f);
    return () => document.removeEventListener('keydown', f);
  });

  const closeBtn = (label: string) => <button type="button" className="lib-x" data-lib-close aria-label={label} onClick={close}>✕</button>;
  const card = (b: Book) => {
    const p = b.progress; const n = pct(p);
    return (
      <article key={b.id} className="lib-card">
        <div className="lib-spine" aria-hidden="true" />
        <div className="lib-card-b">
          <span className="lib-kind">{b.kind || 'Libro'}</span>
          <strong>{b.title}</strong>
          <span className="lib-author">{b.author}{b.died ? ` · †${b.died}` : ''}</span>
          {b.blurb ? <p>{b.blurb}</p> : null}
          {p ? <><div className="lib-prog" role="img" aria-label={`${n}% leído`}><i style={{ width: `${n}%` }} /></div><span className="lib-meta">Página {p.page + 1} de {p.pages} · {n}% · {relDay(p.at)}</span></>
            : <span className="lib-meta">{b.ready ? 'Listo para leer' : 'Se descarga al abrirlo'}</span>}
          <button type="button" className="btn" onClick={() => openBook(b.id)}>{p ? 'Continuar' : 'Leer'}</button>
        </div>
      </article>
    );
  };

  let inner: JSX.Element;
  if (mode === 'reader') {
    if (!book) {
      inner = <><header className="lib-head"><div><h2>Biblioteca</h2></div>{closeBtn('Cerrar')}</header><div className="lib-body"><p className="lib-loading">{loading}</p></div></>;
    } else {
      const n = book.pages.length; const p = book.page;
      inner = (
        <>
          <header className="lib-head reader"><button type="button" className="p-back" onClick={() => { setMode('shelf'); loadShelf(); }}>‹ Librero</button>
            <div className="lib-title"><strong>{book.title}</strong><span>{book.author}</span></div>{closeBtn('Cerrar la biblioteca')}</header>
          <div className="lib-page-wrap"><article key={p} className={'lib-page ' + anim} aria-live="polite">
            {book.pages[p].map((t, i) => <p key={i} dangerouslySetInnerHTML={{ __html: esc(t).replace(/_([^_]+)_/g, '<em>$1</em>') }} />)}</article></div>
          <footer className="lib-foot">
            <button type="button" className="btn ghost" disabled={p === 0} aria-label="Página anterior" onClick={() => go(-1)}>‹ Anterior</button>
            <div className="lib-where"><label htmlFor="lib-range">Página {p + 1} de {n} · {Math.round(((p + 1) / n) * 100)}%</label>
              <input id="lib-range" type="range" min={1} max={n} value={p + 1} onChange={(e) => setPage(Number(e.target.value) - 1)} /></div>
            <button type="button" className="btn" disabled={p === n - 1} aria-label="Página siguiente" onClick={() => go(1)}>Siguiente ›</button>
          </footer>
        </>
      );
    }
  } else {
    const books = (shelf && shelf.books) || [];
    const reading = [...books, ...((shelf && shelf.others) || [])].filter((b) => b.progress && b.progress.page > 0 && pct(b.progress) < 100)
      .sort((a, b) => String(b.progress!.at).localeCompare(String(a.progress!.at)));
    const submit = (e: FormEvent) => { e.preventDefault(); const q = query.trim(); if (q.length >= 3) doSearch(q); };
    inner = (
      <>
        <header className="lib-head"><div><h2>Biblioteca</h2><p>Libros y cuentos cortos de dominio público, para leer un rato.</p></div>{closeBtn('Cerrar la biblioteca')}</header>
        <div className="lib-body">
          {error ? <p className="lib-err">{error}</p> : null}
          {reading.length ? <section><h3>Sigue leyendo</h3><div className="lib-grid">{reading.slice(0, 3).map(card)}</div></section> : null}
          <section><h3>En el librero</h3><div className="lib-grid">{books.length ? books.map(card) : <p className="lib-meta">Cargando…</p>}</div></section>
          <section><h3>Buscar más en Project Gutenberg</h3>
            <form className="lib-search" onSubmit={submit}><label className="sr-only" htmlFor="lib-q">Autor o título</label>
              <input id="lib-q" className="p-input" type="search" placeholder="Autor o título (en español)" value={query} minLength={3} required onChange={(e) => setQuery(e.target.value)} />
              <button type="submit" className="btn ghost" disabled={searching}>{searching ? 'Buscando…' : 'Buscar'}</button></form>
            <p className="lib-meta">{(shelf && shelf.rule) || ''} Gutenberg a veces tarda o no responde: si falla, intenta de nuevo.</p>
            {results ? (results.length ? (
              <ul className="lib-results">{results.map((b) => (
                <li key={b.id}><div><strong>{b.title}</strong><span>{b.author}{b.died ? ` · †${b.died}` : ''}</span></div>
                  {b.publicDomainMx ? <button type="button" className="btn ghost" onClick={() => openBook(b.id)}>Leer</button> : <span className="lib-meta">Aún con derechos en México</span>}</li>
              ))}</ul>
            ) : <p className="lib-meta">Sin resultados en español.</p>) : null}
          </section>
        </div>
      </>
    );
  }
  return (
    <div className="lib" ref={root} hidden={!open} role="dialog" aria-modal="true" aria-label="Biblioteca" onClick={(e) => { if (e.target === root.current) close(); }}>
      <div className="lib-book">{inner}</div>
    </div>
  );
}
