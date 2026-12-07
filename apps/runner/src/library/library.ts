// The bookshelf: public-domain books from Project Gutenberg, read in a modal. No AI involved.
//   catalog   catalog.json next to this file (curated; public domain in Mexico: author and translator died before 1926)
//   search    Gutendex (gutendex.com), Spanish only, filtered to the same rule. It is slow and often answers 503, so
//             results are cached and every failure is reported, never fatal.
//   texts     downloaded once from gutenberg.org into %LOCALAPPDATA%\stratis-office\library\<id>.txt, Gutenberg's
//             header and license footer stripped, then split into fixed pages (so the saved page always matches).
//   progress  %LOCALAPPDATA%\stratis-office\library\progress.json — { <id>: { page, pages, title, author, at } }
import fs from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import type { Book } from '@office/core';
import { OFFICE_STATE_DIR } from '../config.ts';
import { json, type Req, type Res } from '../util.ts';

const HERE = path.dirname(fileURLToPath(import.meta.url));
const DIR = path.join(OFFICE_STATE_DIR, 'library');
const PROGRESS = path.join(DIR, 'progress.json');
const PAGE_CHARS = 1300;
const PD_BEFORE = 1926; // Mexico: 100 years after the author's death

type Progress = NonNullable<Book['progress']>;
interface SearchResult { id: number; title: string; author: string; died: number | null; publicDomainMx: boolean }

function readJson<T>(p: string, d: T): T { try { return JSON.parse(fs.readFileSync(p, 'utf8').replace(/^﻿/, '')); } catch { return d; } }
const writeJson = (p: string, o: unknown) => { fs.mkdirSync(path.dirname(p), { recursive: true }); fs.writeFileSync(p + '.tmp', JSON.stringify(o, null, 1)); fs.renameSync(p + '.tmp', p); };
const catalog = (): Book[] => (readJson<{ books?: Book[] }>(path.join(HERE, 'catalog.json'), { books: [] }).books || []);
const textFile = (id: number) => path.join(DIR, `${id}.txt`);
const validId = (id: number) => Number.isInteger(id) && id > 0 && id < 1e6;

// ---------------------------------------------------------------- Gutenberg text
function strip(raw: string): string {
  let t = raw.replace(/^﻿/, '').replace(/\r\n?/g, '\n');
  const start = t.search(/^\*\*\* ?START OF (THE|THIS) PROJECT GUTENBERG.*$/m);
  if (start >= 0) t = t.slice(t.indexOf('\n', start) + 1);
  const end = t.search(/^\*\*\* ?END OF (THE|THIS) PROJECT GUTENBERG.*$/m);
  if (end >= 0) t = t.slice(0, end);
  return t.replace(/\[Ilustración[^\]]*\]/gi, '').replace(/\n{3,}/g, '\n\n').trim();
}
const downloading = new Map<number, Promise<string>>();
async function download(id: number): Promise<string> {
  const pending = downloading.get(id);
  if (pending) return pending;
  const p = (async () => {
    const urls = [`https://www.gutenberg.org/cache/epub/${id}/pg${id}.txt`, `https://www.gutenberg.org/ebooks/${id}.txt.utf-8`];
    let lastErr: Error | null = null;
    for (const u of urls) {
      try {
        const r = await fetch(u, { signal: AbortSignal.timeout(120000), headers: { 'User-Agent': 'adrians-office-local-reader' } });
        if (!r.ok) { lastErr = new Error(`Gutenberg respondió ${r.status}`); continue; }
        const text = strip(await r.text());
        if (text.length < 200) { lastErr = new Error('el texto vino vacío'); continue; }
        fs.mkdirSync(DIR, { recursive: true });
        fs.writeFileSync(textFile(id), text, 'utf8');
        return text;
      } catch (e) { lastErr = e as Error; }
    }
    throw new Error(lastErr && lastErr.name === 'TimeoutError' ? 'Gutenberg tardó demasiado; intenta de nuevo' : (lastErr && lastErr.message) || 'no se pudo descargar');
  })().finally(() => downloading.delete(id));
  downloading.set(id, p);
  return p;
}
const cached = (id: number) => fs.existsSync(textFile(id));

// Paragraphs packed into pages of about PAGE_CHARS; a very long paragraph is cut at sentence ends.
function paginate(text: string): string[][] {
  const paras = text.split(/\n\s*\n/).map((p) => p.replace(/\s*\n\s*/g, ' ').trim()).filter(Boolean);
  const pages: string[][] = []; let cur: string[] = [];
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
const pageCache = new Map<number, string[][]>();
async function pages(id: number): Promise<string[][]> {
  const hit = pageCache.get(id);
  if (hit) return hit;
  const text = cached(id) ? fs.readFileSync(textFile(id), 'utf8') : await download(id);
  const p = paginate(text);
  pageCache.set(id, p);
  return p;
}

// ---------------------------------------------------------------- Gutendex search (public domain in Mexico only)
interface GutPerson { name?: string; death_year?: number | null }
interface GutBook { id: number; title?: string; authors?: GutPerson[]; translators?: GutPerson[]; media_type?: string; formats?: Record<string, string> }
const searchCache = new Map<string, { at: number; results: SearchResult[] }>();
const metaCache = new Map<number, SearchResult>();
const isPdMx = (b: GutBook) => (b.authors || []).every((a) => a.death_year != null && a.death_year < PD_BEFORE)
  && (b.translators || []).every((a) => a.death_year != null && a.death_year < PD_BEFORE);
const nameOf = (a: GutPerson) => { const [last, first] = String(a.name || '').split(', '); return first ? `${first} ${last}` : last; };
async function search(q: string): Promise<SearchResult[]> {
  const key = q.trim().toLowerCase();
  const hit = searchCache.get(key);
  if (hit && Date.now() - hit.at < 3600000) return hit.results;
  let lastErr: Error | null = null;
  for (let i = 0; i < 2; i++) {
    try {
      const r = await fetch(`https://gutendex.com/books/?languages=es&search=${encodeURIComponent(key)}`, { signal: AbortSignal.timeout(45000) });
      if (!r.ok) { lastErr = new Error(`Gutendex respondió ${r.status}`); continue; }
      const j = await r.json() as { results?: GutBook[] };
      // Text books only: audiobooks (LibriVox) also list a text/plain readme.
      const results = (j.results || []).filter((b) => b.media_type === 'Text' && Object.entries(b.formats || {}).some(([f, u]) => f.startsWith('text/plain') && !/readme/i.test(u))).map((b) => {
        const author = (b.authors || []).map(nameOf).join(', ') || 'Anónimo';
        const died = Math.max(...(b.authors || []).map((a) => a.death_year || 0), 0) || null;
        const out: SearchResult = { id: b.id, title: String(b.title || '').slice(0, 140), author, died, publicDomainMx: isPdMx(b) };
        metaCache.set(b.id, out);
        return out;
      });
      searchCache.set(key, { at: Date.now(), results });
      return results;
    } catch (e) { lastErr = e as Error; }
  }
  throw new Error(lastErr && lastErr.name === 'TimeoutError' ? 'Gutendex no respondió a tiempo; intenta de nuevo' : (lastErr && lastErr.message) || 'Gutendex no respondió');
}

// ---------------------------------------------------------------- progress
const progress = (): Record<string, Progress> => readJson(PROGRESS, {});
function saveProgress(id: number, page: number, pagesN: number, meta: { title: string; author: string }): Progress {
  const all = progress();
  all[id] = { page, pages: pagesN, title: meta.title, author: meta.author, at: new Date().toISOString() };
  writeJson(PROGRESS, all);
  return all[id];
}
function metaFor(id: number): { title: string; author: string } {
  const c = catalog().find((b) => b.id === id);
  if (c) return { title: c.title, author: c.author };
  const m = metaCache.get(id) || progress()[id];
  return m ? { title: m.title, author: m.author } : { title: `Libro ${id}`, author: '' };
}

// Downloads the catalog in the background, one book at a time, so opening one is instant later.
export async function prefetch(): Promise<void> {
  for (const b of catalog()) {
    if (cached(b.id)) continue;
    try { await download(b.id); } catch { /* next start retries */ }
  }
}

// ---------------------------------------------------------------- HTTP (/api/library…)
export function createLibrary({ authorized, readBody }: { authorized(req: Req): boolean; readBody(req: Req): Promise<any> }) {
  async function handle(req: Req, res: Res, url: URL): Promise<void> {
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
      return json(res, 502, { error: String((e as Error)?.message || 'Error').slice(0, 200) });
    }
  }
  return { handle };
}
