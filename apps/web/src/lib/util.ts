// Small shared helpers: formatting, localStorage, the console token and the mode (live / mock).

export const esc = (s: unknown): string =>
  String(s == null ? '' : s).replace(/[&<>"']/g, (c) => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' })[c] as string);

export const store = {
  get: (k: string): string | null => { try { return localStorage.getItem(k); } catch { return null; } },
  set: (k: string, v: string): void => { try { localStorage.setItem(k, v); } catch { /* storage unavailable */ } },
  remove: (k: string): void => { try { localStorage.removeItem(k); } catch { /* storage unavailable */ } },
};

const params = new URLSearchParams(location.search);
export const MODE: 'live' | 'mock' = params.get('mock') === '1' ? 'mock' : 'live';

// Token: read ?k= once, keep it for this tab only, and remove it from the address bar.
export const token: string | null = (() => {
  let t: string | null = null;
  try { t = sessionStorage.getItem('officeToken'); } catch { /* storage blocked */ }
  const k = params.get('k');
  if (k) {
    t = k;
    try { sessionStorage.setItem('officeToken', k); } catch { /* storage blocked */ }
    params.delete('k');
    try { history.replaceState(null, '', location.pathname + (params.toString() ? '?' + params : '') + location.hash); } catch { /* sandboxed */ }
  }
  return t;
})();
export const hasToken = (): boolean => MODE === 'mock' || !!token;

/** POST to a token-protected endpoint. */
export async function post<T = any>(route: string, body: unknown): Promise<T> {
  if (MODE === 'mock') throw new Error('modo ejemplo');
  if (!token) throw new Error('Falta el token de la consola. Abre la URL que imprimió el servidor.');
  const r = await fetch(route, { method: 'POST', headers: { 'X-Office-Token': token, 'Content-Type': 'application/json' }, body: JSON.stringify(body), cache: 'no-store' });
  const j = await r.json().catch(() => ({}));
  if (!r.ok) throw new Error((j as { error?: string }).error || 'Error ' + r.status);
  return j as T;
}

// ---------------------------------------------------------------- dates
export const hm = (d: Date): string => d.toLocaleTimeString('es-MX', { hour: '2-digit', minute: '2-digit', hour12: false });
export function fmtTime(ts: string | null | undefined): string {
  if (!ts) return '—';
  const d = new Date(ts); const now = new Date();
  if (d.toDateString() === now.toDateString()) return hm(d);
  const y = new Date(now); y.setDate(now.getDate() - 1);
  if (d.toDateString() === y.toDateString()) return 'ayer ' + hm(d);
  return d.toLocaleDateString('es-MX', { day: 'numeric', month: 'short' }).replace('.', '') + ' ' + hm(d);
}
export function fmtNext(ts: string | null | undefined): string {
  if (!ts) return '—';
  const d = new Date(ts); const now = new Date();
  if (d.toDateString() === now.toDateString()) return 'hoy ' + hm(d);
  const t = new Date(now); t.setDate(now.getDate() + 1);
  if (d.toDateString() === t.toDateString()) return 'mañana ' + hm(d);
  return d.toLocaleDateString('es-MX', { weekday: 'short', day: 'numeric', month: 'short' }).replace(/[.,]/g, '') + ' ' + hm(d);
}
export function rel(ts: string | null | undefined): string {
  if (!ts) return '';
  const m = Math.round((Date.now() - Date.parse(ts)) / 60000);
  if (m < 1) return 'ahora';
  if (m < 60) return `hace ${m} min`;
  const h = Math.round(m / 60); if (h < 48) return `hace ${h} h`;
  return `hace ${Math.round(h / 24)} d`;
}
export const relMin = (ts: string): string => {
  const m = Math.max(0, Math.round((Date.now() - Date.parse(ts)) / 60000));
  return m < 1 ? 'ahora' : m < 60 ? `hace ${m} min` : m < 2880 ? `hace ${Math.round(m / 60)} h` : `hace ${Math.round(m / 1440)} d`;
};
export const plural = (n: number, one: string, many: string): string => `${n} ${n === 1 ? one : many}`;
/** "9:30" from an ISO time. */
export const hmIso = (isoStr: string | null | undefined): string => String(isoStr || '').slice(11, 16).replace(/^0/, '');
/** "9:30" (local) from an ISO timestamp. */
export const clock = (iso: string | null | undefined): string => { if (!iso) return ''; const d = new Date(iso); return `${d.getHours()}:${String(d.getMinutes()).padStart(2, '0')}`; };
export const fmtMin = (m: number): string => (m >= 60 ? `${Math.floor(m / 60)} h${m % 60 ? ' ' + String(m % 60).padStart(2, '0') : ''}` : `${m} min`);

export async function copyText(text: string, toast: (m: string) => void): Promise<void> {
  try { await navigator.clipboard.writeText(text); toast('Copiado'); } catch { toast('No se pudo copiar: selecciona el texto'); }
}

// ---------------------------------------------------------------- markdown (escape first; rendered as HTML)
function inline(s: string): string {
  return esc(s)
    .replace(/`([^`]+)`/g, '<code>$1</code>')
    .replace(/\*\*([^*]+)\*\*/g, '<strong>$1</strong>')
    .replace(/\[([^\]]+)\]\(([^)]+)\)/g, '$1');
}
/** Markdown of a Claude message (console). */
export function md(src: string): string {
  const lines = String(src || '').replace(/\r/g, '').split('\n'); let out = ''; let i = 0;
  while (i < lines.length) {
    const l = lines[i];
    if (/^\s*```/.test(l)) { const code: string[] = []; i++; while (i < lines.length && !/^\s*```/.test(lines[i])) code.push(lines[i++]); i++; out += `<pre class="md-code"><code>${esc(code.join('\n'))}</code></pre>`; continue; }
    if (/^\s*\|.*\|\s*$/.test(l)) {
      const rows: string[] = []; while (i < lines.length && /^\s*\|.*\|\s*$/.test(lines[i])) rows.push(lines[i++]);
      const cells = (r: string) => r.trim().replace(/^\||\|$/g, '').split('|').map((c) => c.trim());
      const body = rows.filter((r) => !/^\s*\|[\s:|-]+\|\s*$/.test(r));
      out += '<div class="md-table"><table>' + body.map((r, k) => '<tr>' + cells(r).map((c) => (k === 0 ? `<th>${inline(c)}</th>` : `<td>${inline(c)}</td>`)).join('') + '</tr>').join('') + '</table></div>';
      continue;
    }
    if (/^\s*[-*]\s+/.test(l)) { let h = '<ul>'; while (i < lines.length && /^\s*[-*]\s+/.test(lines[i])) h += `<li>${inline(lines[i++].replace(/^\s*[-*]\s+/, ''))}</li>`; out += h + '</ul>'; continue; }
    if (/^\s*\d+[.)]\s+/.test(l)) { let h = '<ol>'; while (i < lines.length && /^\s*\d+[.)]\s+/.test(lines[i])) h += `<li>${inline(lines[i++].replace(/^\s*\d+[.)]\s+/, ''))}</li>`; out += h + '</ol>'; continue; }
    if (/^#{1,6}\s/.test(l)) { out += `<p class="md-h">${inline(l.replace(/^#+\s*/, ''))}</p>`; i++; continue; }
    if (!l.trim()) { i++; continue; }
    const para: string[] = []; while (i < lines.length && lines[i].trim() && !/^\s*(```|\||[-*]\s|\d+[.)]\s|#{1,6}\s)/.test(lines[i])) para.push(lines[i++]);
    out += `<p>${para.map(inline).join('<br>')}</p>`;
  }
  return out;
}
/** Small markdown for Karen's meeting preps: headings, bold, code, bullets and checkboxes. */
export function mdLite(text: string): string {
  const out: string[] = []; let list = false;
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

/** Tiny external store helper for useSyncExternalStore. */
export class Emitter {
  private subs = new Set<() => void>();
  private version = 0;
  subscribe = (fn: () => void): (() => void) => { this.subs.add(fn); return () => { this.subs.delete(fn); }; };
  getVersion = (): number => this.version;
  emit(): void { this.version++; for (const fn of this.subs) fn(); }
}
