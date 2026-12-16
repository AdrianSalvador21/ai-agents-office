// Hash routes (#/tablero?q=SED-1): the page itself always stays at "/", so the relative API paths keep working.
import { useSyncExternalStore } from 'react';

export type Page = 'inicio' | 'sesiones' | 'corridas' | 'tablero' | 'flujos' | 'midia' | 'uso';
export const PAGES: Page[] = ['inicio', 'sesiones', 'corridas', 'tablero', 'flujos', 'midia', 'uso'];

export interface Route { page: Page; params: URLSearchParams }

function read(): Route {
  const raw = location.hash.replace(/^#\/?/, '');
  const [path, query] = raw.split('?');
  const page = (PAGES as string[]).includes(path) ? (path as Page) : 'inicio';
  return { page, params: new URLSearchParams(query || '') };
}

let current = read();
const subs = new Set<() => void>();
window.addEventListener('hashchange', () => { current = read(); for (const fn of subs) fn(); window.scrollTo(0, 0); });

export function useRoute(): Route {
  return useSyncExternalStore((fn) => { subs.add(fn); return () => { subs.delete(fn); }; }, () => current);
}

export const href = (page: Page, params?: Record<string, string>): string =>
  '#/' + (page === 'inicio' ? '' : page) + (params && Object.keys(params).length ? '?' + new URLSearchParams(params) : '');
