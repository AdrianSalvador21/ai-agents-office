// The right-hand panel: header (brand, library, guide, theme, hide), the four sections, the status line, the chat
// sheet and the welcome guide.
import type { JSX } from 'react';
import { useEffect, useState, type KeyboardEvent } from 'react';
import { stratisManifest } from '@office/business-stratis';
import { workItems } from '@office/business-stratis/web';
import { store } from '../lib/util.ts';
import { summaryStore } from '../state/summary.ts';
import { consoleStore } from '../state/console.ts';
import { mydayStore } from '../state/myday.ts';
import { useStore, useUi, VIEWS, type View } from '../app/context.tsx';
import { inScope } from '../app/scope.ts';
import { Hoy, nextItems } from './Hoy.tsx';
import { Trabajo } from './Trabajo.tsx';
import { Equipo } from './Equipo.tsx';
import { MiDia } from './MiDia.tsx';
import { StatusLine } from './StatusLine.tsx';
import { ChatSheet } from './ChatSheet.tsx';
import { Welcome } from './Welcome.tsx';

const SUN = <svg viewBox="0 0 24 24" aria-hidden="true"><circle cx="12" cy="12" r="4" /><path d="M12 2v2M12 20v2M4.9 4.9l1.4 1.4M17.7 17.7l1.4 1.4M2 12h2M20 12h2M4.9 19.1l1.4-1.4M17.7 6.3l1.4-1.4" /></svg>;
const MOON = <svg viewBox="0 0 24 24" aria-hidden="true"><path d="M21 12.8A9 9 0 1 1 11.2 3a7 7 0 0 0 9.8 9.8z" /></svg>;
const BOOK = <svg viewBox="0 0 24 24" aria-hidden="true"><path d="M4 19.5V5a2 2 0 0 1 2-2h13v16H6a2 2 0 0 0-2 2" /><path d="M6 19h13v3H6a2 2 0 0 1 0-3z" /></svg>;
const TAB_ICONS: Record<View, JSX.Element> = {
  hoy: <svg viewBox="0 0 24 24" aria-hidden="true"><circle cx="12" cy="12" r="4" /><path d="M12 2v2M12 20v2M4.9 4.9l1.4 1.4M17.7 17.7l1.4 1.4M2 12h2M20 12h2M4.9 19.1l1.4-1.4M17.7 6.3l1.4-1.4" /></svg>,
  trabajo: <svg viewBox="0 0 24 24" aria-hidden="true"><rect x="3" y="4" width="18" height="16" rx="2" /><path d="M3 10h18M9 4v16" /></svg>,
  equipo: <svg viewBox="0 0 24 24" aria-hidden="true"><circle cx="9" cy="8" r="3" /><path d="M3 20c0-3.3 2.7-6 6-6s6 2.7 6 6" /><circle cx="17" cy="9" r="2.5" /><path d="M16 14.2c2.8.4 5 2.8 5 5.8" /></svg>,
  midia: <svg viewBox="0 0 24 24" aria-hidden="true"><rect x="4" y="5" width="16" height="16" rx="2" /><path d="M8 3v4M16 3v4M4 10h16" /></svg>,
};
const TAB_LABEL: Record<View, string> = { hoy: 'Hoy', trabajo: 'Trabajo', equipo: 'Equipo', midia: 'Mi día' };

// Theme: follows prefers-color-scheme until the user picks one; the choice lives in localStorage.
const mq = window.matchMedia ? window.matchMedia('(prefers-color-scheme: dark)') : null;
const currentTheme = () => document.documentElement.getAttribute('data-theme') || (mq && mq.matches ? 'dark' : 'light');

export function Panel() {
  const ui = useUi();
  const sum = useStore(summaryStore);
  const conv = useStore(consoleStore);
  const md = useStore(mydayStore);
  const [theme, setTheme] = useState(currentTheme());
  useEffect(() => { if (!mq) return; const f = () => setTheme(currentTheme()); mq.addEventListener('change', f); return () => mq.removeEventListener('change', f); }, []);
  const dark = theme === 'dark';
  const toggleTheme = () => { const next = dark ? 'light' : 'dark'; document.documentElement.setAttribute('data-theme', next); store.set('office.theme', next); setTheme(next); };

  // Badges.
  const d = sum.data;
  const nHoy = d ? nextItems(d, ui.scopeMode, conv, md.st).length : 0;
  const nTrabajo = d ? workItems(d).filter((w) => inScope(d, ui.scopeMode, w) && w.group === 'tuyo').length : 0;
  const nEquipo = conv.threads.filter((t) => t.status === 'waiting').length;
  const badges: Record<View, number> = { hoy: nHoy, trabajo: nTrabajo, equipo: nEquipo, midia: 0 };

  const onTabsKey = (e: KeyboardEvent) => {
    if (e.key !== 'ArrowRight' && e.key !== 'ArrowLeft') return;
    const i = VIEWS.indexOf(ui.view); const n = VIEWS[(i + (e.key === 'ArrowRight' ? 1 : VIEWS.length - 1)) % VIEWS.length];
    ui.showView(n); document.getElementById('tab-' + n)?.focus(); e.preventDefault();
  };

  // Escape closes the guide, then the chat.
  useEffect(() => {
    const f = (e: globalThis.KeyboardEvent) => { if (e.key !== 'Escape' || ui.libraryOpen) return; if (ui.welcome) ui.setWelcome(false); else if (ui.chatOpen) ui.closeChat(); };
    document.addEventListener('keydown', f); return () => document.removeEventListener('keydown', f);
  }, [ui]);

  const r = ui.selected ? stratisManifest.characters.find((c) => c.id === ui.selected) : null;
  const showSel = !!ui.selected && !consoleStore.isRunnable(ui.selected);

  return (
    <main className="panel" id="panel">
      <header className="p-head" id="panel-top">
        <div className="p-head-row">
          <span className="p-brand">{stratisManifest.name}</span>
          <button type="button" className="p-round" id="library-open" aria-label="Abrir la biblioteca" title="Biblioteca: leer un rato" onClick={() => ui.setLibraryOpen(true)}>{BOOK}</button>
          <button type="button" className="p-round" id="help-open" aria-label="Cómo funciona la oficina" title="Cómo funciona" onClick={() => ui.setWelcome(true)}>?</button>
          <button type="button" className="p-round" id="theme-toggle" aria-label={dark ? 'Cambiar a tema claro' : 'Cambiar a tema oscuro'} title={dark ? 'Cambiar a tema claro' : 'Cambiar a tema oscuro'} onClick={toggleTheme}>{dark ? SUN : MOON}</button>
          <button type="button" className="p-hide" id="panel-collapse" title="Ocultar el panel y ver la oficina completa" onClick={() => ui.setCollapsed(true)}>Ocultar panel</button>
        </div>
        <nav className="p-tabs" role="tablist" aria-label="Secciones del panel" onKeyDown={onTabsKey}>
          {VIEWS.map((v) => (
            <button key={v} type="button" role="tab" id={'tab-' + v} data-view={v} aria-controls={'view-' + v} aria-selected={ui.view === v} tabIndex={ui.view === v ? 0 : -1} onClick={() => ui.showView(v)}>
              {TAB_ICONS[v]}<span>{TAB_LABEL[v]}</span><span className="p-badge" id={'n-' + v}>{badges[v] ? String(badges[v]) : ''}</span>
            </button>
          ))}
        </nav>
      </header>

      <div className="views" id="views">
        {showSel ? (
          <p className="selection" id="selection"><b>{r ? r.person : (ui.selected === 'boss' || ui.selected === 'ceo') ? stratisManifest.boss.name : ui.selected}</b>{r && r.does ? ` ${r.does}.` : ''} <button type="button" className="link" id="clear-sel" onClick={() => ui.setSelected(null)}>quitar</button></p>
        ) : null}
        <div className="view" id="view-hoy" role="tabpanel" aria-labelledby="tab-hoy" hidden={ui.view !== 'hoy'}><Hoy /></div>
        <div className="view" id="view-trabajo" role="tabpanel" aria-labelledby="tab-trabajo" hidden={ui.view !== 'trabajo'}><Trabajo /></div>
        <div className="view" id="view-equipo" role="tabpanel" aria-labelledby="tab-equipo" hidden={ui.view !== 'equipo'}><Equipo /></div>
        <div className="view" id="view-midia" role="tabpanel" aria-labelledby="tab-midia" hidden={ui.view !== 'midia'}><MiDia /></div>
      </div>

      <footer className="p-foot" id="p-foot"><StatusLine /></footer>
      <ChatSheet />
      {ui.welcome ? <Welcome /> : null}
    </main>
  );
}
