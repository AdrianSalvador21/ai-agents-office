// UI state shared by the panel, the chat sheet and the office (what is open, selected, filtered).
import { createContext, useCallback, useContext, useMemo, useRef, useState, useSyncExternalStore, type ReactNode } from 'react';
import { store, type Emitter } from '../lib/util.ts';
import { consoleStore } from '../state/console.ts';

export type View = 'hoy' | 'trabajo' | 'equipo' | 'midia';
export const VIEWS: View[] = ['hoy', 'trabajo', 'equipo', 'midia'];
export type ScopeMode = 'actual' | 'sprints' | 'todo';

interface Ui {
  view: View;
  showView: (v: View) => void;
  scopeMode: ScopeMode;
  setScopeMode: (s: ScopeMode) => void;
  selected: string | null;
  setSelected: (id: string | null) => void;
  collapsed: boolean;
  setCollapsed: (on: boolean) => void;
  chatOpen: boolean;
  openConsole: (char: string, arg?: string) => void;
  closeChat: () => void;
  welcome: boolean;
  setWelcome: (on: boolean) => void;
  libraryOpen: boolean;
  setLibraryOpen: (on: boolean) => void;
  openKey: string | null;
  setOpenKey: (k: string | null) => void;
  /** Meeting to expand in Mi día (from Hoy's "Ver preparación"). */
  meeting: number | null;
  openMeeting: (i: number | null) => void;
  toastMsg: string;
  toast: (m: string) => void;
}

const Ctx = createContext<Ui | null>(null);
export const useUi = (): Ui => { const c = useContext(Ctx); if (!c) throw new Error('UiProvider missing'); return c; };

/** Re-renders when an Emitter store changes. */
export function useStore<T extends Emitter>(s: T): T {
  useSyncExternalStore(s.subscribe, s.getVersion);
  return s;
}

const PANEL_KEY = 'office.panelCollapsed';

export function UiProvider({ children }: { children: ReactNode }) {
  const [view, setView] = useState<View>(() => (VIEWS.includes(store.get('office.view') as View) ? (store.get('office.view') as View) : 'hoy'));
  const [scopeMode, setScope] = useState<ScopeMode>(() => (['sprints', 'actual', 'todo'].includes(store.get('office.scope') || '') ? (store.get('office.scope') as ScopeMode) : 'actual'));
  const [selected, setSelected] = useState<string | null>(null);
  const [collapsed, setCollapsedState] = useState<boolean>(() => store.get(PANEL_KEY) === '1');
  const [chatOpen, setChatOpen] = useState(false);
  const [welcome, setWelcomeState] = useState<boolean>(() => store.get('office.welcomed') !== '1');
  const [libraryOpen, setLibraryOpen] = useState(false);
  const [openKey, setOpenKey] = useState<string | null>(null);
  const [meeting, setMeeting] = useState<number | null>(null);
  const [toastMsg, setToast] = useState('');
  const toastTimer = useRef<number | undefined>(undefined);

  const setCollapsed = useCallback((on: boolean) => { setCollapsedState(on); store.set(PANEL_KEY, on ? '1' : '0'); }, []);
  const showView = useCallback((v: View) => {
    setView(v); store.set('office.view', v); setCollapsedState((c) => { if (c) store.set(PANEL_KEY, '0'); return false; });
    const vs = document.getElementById('views'); if (vs) vs.scrollTop = 0;
  }, []);
  const toast = useCallback((m: string) => {
    setToast(m); window.clearTimeout(toastTimer.current);
    toastTimer.current = window.setTimeout(() => setToast(''), 2600);
  }, []);
  const openConsole = useCallback((char: string, arg?: string) => {
    if (!consoleStore.isRunnable(char)) return;
    setCollapsedState(false); setChatOpen(true);
    consoleStore.select(char, arg);
  }, []);
  const setWelcome = useCallback((on: boolean) => { setWelcomeState(on); if (!on) store.set('office.welcomed', '1'); }, []);
  const setScopeMode = useCallback((s: ScopeMode) => { setScope(s); store.set('office.scope', s); }, []);
  const openMeeting = useCallback((i: number | null) => { setMeeting(i); }, []);

  const value = useMemo<Ui>(() => ({
    view, showView, scopeMode, setScopeMode, selected, setSelected, collapsed, setCollapsed,
    chatOpen, openConsole, closeChat: () => setChatOpen(false), welcome, setWelcome,
    libraryOpen, setLibraryOpen, openKey, setOpenKey, meeting, openMeeting, toastMsg, toast,
  }), [view, showView, scopeMode, setScopeMode, selected, collapsed, setCollapsed, chatOpen, openConsole, welcome, setWelcome, libraryOpen, openKey, meeting, openMeeting, toastMsg, toast]);

  return <Ctx.Provider value={value}>{children}</Ctx.Provider>;
}
