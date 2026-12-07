// Adrian's Office — the bookshelf: public-domain books from Project Gutenberg, read in a modal. No AI involved.
//   catalog   dashboard/library/catalog.json (curated; public domain in Mexico: author and translator died before 1926)
//   search    Gutendex (gutendex.com), Spanish only, filtered to the same rule. It is slow and often answers 503, so
//             results are cached and every failure is reported, never fatal.
//   texts     downloaded once from gutenberg.org into %LOCALAPPDATA%\stratis-office\library\<id>.txt, Gutenberg's
//             header and license footer stripped, then split into fixed pages (so the saved page always matches).
//   progress  %LOCALAPPDATA%\stratis-office\library\progress.json — { <id>: { page, pages, title, author, at } }
import fs from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';

const HERE = path.dirname(fileURLToPath(import.meta.url));
const LOCAL = process.env.LOCALAPPDATA || path.join(process.env.USERPROFILE || '', 'AppData', 'Local');
const DIR = path.join(LOCAL, 'stratis-office', 'library');
const PROGRESS = path.join(DIR, 'progress.json');
const PAGE_CHARS = 1300;
const PD_BEFORE = 1926; // Mexico: 100 years after the author's death

const readJson = (p, d) => { try { return JSON.parse(fs.readFileSync(p, 'utf8').replace(/^﻿/, '')); } catch { return d; } };
const writeJson = (p, o) => { fs.mkdirSync(path.dirname(p), { recursive: true }); fs.writeFileSync(p + '.tmp', JSON.stringify(o, null, 1)); fs.renameSync(p + '.tmp', p); };
const catalog = () => (readJson(path.join(HERE, 'catalog.json'), { books: [] }).books || []);
const textFile = (id) => path.join(DIR, `${id}.txt`);
const validId = (id) => Number.isInteger(id) && id > 0 && id < 1e6;

// ---------------------------------------------------------------- Gutenberg text
function strip(raw) {
  let t = raw.replace(/^﻿/, '').replace(/\r\n?/g, '\n');
  const start = t.search(/^\*\*\* ?START OF (THE|THIS) PROJECT GUTENBERG.*$/m);
  if (start >= 0) t = t.slice(t.indexOf('\n', start) + 1);
  const end = t.search(/^\*\*\* ?END OF (THE|THIS) PROJECT GUTENBERG.*$/m);
  if (end >= 0) t = t.slice(0, end);
  return t.replace(/\[Ilustración[^\]]*\]/gi, '').replace(/\n{3,}/g, '\n\n').trim();
}
const downloading = new Map(); // id -> promise
async function download(id) {
  if (downloading.has(id)) return downloading.get(id);
  const p = (async () => {
    const urls = [`https://www.gutenberg.org/cache/epub/${id}/pg${id}.txt`, `https://www.gutenberg.org/ebooks/${id}.txt.utf-8`];
    let lastErr = null;
    for (const u of urls) {
      try {
        const r = await fetch(u, { signal: AbortSignal.timeout(120000), headers: { 'User-Agent': 'adrians-office-local-reader' } });
        if (!r.ok) { lastErr = new Error(`Gutenberg respondió ${r.status}`); continue; }
        const text = strip(await r.text());
        if (text.length < 200) { lastErr = new Error('el texto vino vacío'); continue; }
        fs.mkdirSync(DIR, { recursive: true });
        fs.writeFileSync(textFile(id), text, 'utf8');
        return text;
      } catch (e) { lastErr = e; }
    }
    throw new Error(lastErr && lastErr.name === 'TimeoutError' ? 'Gutenberg tardó demasiado; intenta de nuevo' : (lastErr && lastErr.message) || 'no se pudo descargar');
  })().finally(() => downloading.delete(id));
  downloading.set(id, p);
  return p;
}
const cached = (id) => fs.existsSync(textFile(id));

// Paragraphs packed into pages of about PAGE_CHARS; a very long paragraph is cut at sentence ends.
function paginate(text) {
  const paras = text.split(/\n\s*\n/).map((p) => p.replace(/\s*\n\s*/g, ' ').trim()).filter(Boolean);
  const pages = []; let cur = [];
  let len = 0;
  const push = () => { if (cur.length) pages.push(cur); cur = []; len = 0; };
  for (let p of paras) {
    while (p.length > PAGE_CHARS * 1.4) {
      const cut = p.lastIndexOf('. ', PAGE_CHARS) > PAGE_CHARS / 2 ? p.lastIndexOf('. ', PAGE_CHARS) + 1 : PAGE_CHARS;
      push(); pages.push([p.slice(0, cut).trim()]); p = p.slice(cut).trim();
    }
    if (len + p.length > PAGE_CHARS && len > 0) push();
    cur.push(p); len += p.length;
  }
  push();
  return pages;
}
const pageCache = new Map(); // id -> pages
async function pages(id) {
  if (pageCache.has(id)) return pageCache.get(id);
  const text = cached(id) ? fs.readFileSync(textFile(id), 'utf8') : await download(id);
  const p = paginate(text);
  pageCache.set(id, p);
  return p;
}

// ---------------------------------------------------------------- Gutendex search (public domain in Mexico only)
const searchCache = new Map(); // q -> { at, results }
const metaCache = new Map();   // id -> { title, author, died }
const isPdMx = (b) => (b.authors || []).every((a) => a.death_year != null && a.death_year < PD_BEFORE)
  && (b.translators || []).every((a) => a.death_year != null && a.death_year < PD_BEFORE);
const nameOf = (a) => { const [last, first] = String(a.name || '').split(', '); return first ? `${first} ${last}` : last; };
async function search(q) {
  const key = q.trim().toLowerCase();
  const hit = searchCache.get(key);
  if (hit && Date.now() - hit.at < 3600000) return hit.results;
  let lastErr = null;
  for (let i = 0; i < 2; i++) {
    try {
      const r = await fetch(`https://gutendex.com/books/?languages=es&search=${encodeURIComponent(key)}`, { signal: AbortSignal.timeout(45000) });
      if (!r.ok) { lastErr = new Error(`Gutendex respondió ${r.status}`); continue; }
      const j = await r.json();
      // Text books only: audiobooks (LibriVox) also list a text/plain readme.
      const results = (j.results || []).filter((b) => b.media_type === 'Text' && Object.entries(b.formats || {}).some(([f, u]) => f.startsWith('text/plain') && !/readme/i.test(u))).map((b) => {
        const author = (b.authors || []).map(nameOf).join(', ') || 'Anónimo';
        const died = Math.max(...(b.authors || []).map((a) => a.death_year || 0), 0) || null;
        const out = { id: b.id, title: String(b.title || '').slice(0, 140), author, died, publicDomainMx: isPdMx(b) };
        metaCache.set(b.id, out);
        return out;
      });
      searchCache.set(key, { at: Date.now(), results });
      return results;
    } catch (e) { lastErr = e; }
  }
  throw new Error(lastErr && lastErr.name === 'TimeoutError' ? 'Gutendex no respondió a tiempo; intenta de nuevo' : (lastErr && lastErr.message) || 'Gutendex no respondió');
}

// ---------------------------------------------------------------- progress
const progress = () => readJson(PROGRESS, {});
function saveProgress(id, page, pagesN, meta) {
  const all = progress();
  all[id] = { page, pages: pagesN, title: meta.title, author: meta.author, at: new Date().toISOString() };
  writeJson(PROGRESS, all);
  return all[id];
}
function metaFor(id) {
  const c = catalog().find((b) => b.id === id);
  if (c) return { title: c.title, author: c.author };
  const m = metaCache.get(id) || progress()[id];
  return m ? { title: m.title, author: m.author } : { title: `Libro ${id}`, author: '' };
}

// Downloads the catalog in the background, one book at a time, so opening one is instant later.
export async function prefetch() {
  for (const b of catalog()) {
    if (cached(b.id)) continue;
    try { await download(b.id); } catch { /* next start retries */ }
  }
}

// ---------------------------------------------------------------- HTTP (/api/library…)
export function createLibrary({ authorized, readBody }) {
  const json = (res, code, obj) => { res.writeHead(code, { 'Content-Type': 'application/json; charset=utf-8', 'Cache-Control': 'no-store' }); res.end(JSON.stringify(obj)); };
  async function handle(req, res, url) {
    const route = url.pathname.replace(/^\/api\/library\/?/, '');
    try {
      if (req.method === 'GET' && route === '') {
        const prog = progress();
        const books = catalog().map((b) => ({ ...b, ready: cached(b.id), progress: prog[b.id] || null }));
        const others = Object.entries(prog).filter(([id]) => !books.some((b) => String(b.id) === id))
          .map(([id, p]) => ({ id: Number(id), title: p.title, author: p.author, ready: cached(Number(id)), progress: p }));
        return json(res, 200, { books, others, rule: `Dominio público en México: autor y traductor murieron antes de ${PD_BEFORE}.` });
      }
      if (req.method === 'GET' && route === 'search') {
        const q = String(url.searchParams.get('q') || '').slice(0, 80);
        if (q.trim().length < 3) return json(res, 400, { error: 'Escribe al menos 3 letras.' });
        return json(res, 200, { results: await search(q) });
      }
      if (req.method === 'GET' && route === 'book') {
        const id = Number(url.searchParams.get('id'));
        if (!validId(id)) return json(res, 400, { error: 'Libro inválido.' });
        const meta = catalog().find((b) => b.id === id) || metaCache.get(id);
        if (meta && meta.publicDomainMx === false) return json(res, 403, { error: 'Ese libro no es de dominio público en México.' });
        const p = await pages(id);
        const prog = progress()[id];
        return json(res, 200, { id, ...metaFor(id), pages: p, page: prog ? Math.min(prog.page, p.length - 1) : 0 });
      }
      if (req.method === 'POST' && route === 'progress') {
        if (!authorized(req)) return json(res, 403, { error: 'Falta el token. Abre la URL que imprimió el servidor.' });
        const b = await readBody(req);
        const id = Number(b.id); const page = Number(b.page);
        if (!validId(id) || !Number.isInteger(page) || page < 0) return json(res, 400, { error: 'Datos inválidos.' });
        const p = pageCache.get(id) || (cached(id) ? await pages(id) : null);
        if (!p) return json(res, 409, { error: 'Ese libro no está descargado.' });
        return json(res, 200, { progress: saveProgress(id, Math.min(page, p.length - 1), p.length, metaFor(id)) });
      }
      return json(res, 404, { error: 'Ruta desconocida.' });
    } catch (e) {
      return json(res, 502, { error: String(e && e.message || 'Error').slice(0, 200) });
    }
  }
  return { handle };
}
