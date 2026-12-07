// The 3D office (left side). Mounts the engine with the business manifest and keeps the characters in sync with the
// data: pipeline runs, live Claude Code sessions, the chat threads and Karen's own work.
import { useEffect, useRef } from 'react';
import type { CharState, OfficeEngine, Summary } from '@office/core';
import { createOffice } from '@office/engine';
import { stratisManifest } from '@office/business-stratis';
import { rel } from '../lib/util.ts';
import { summaryStore } from '../state/summary.ts';
import { consoleStore } from '../state/console.ts';
import { mydayStore } from '../state/myday.ts';
import { useStore, useUi } from './context.tsx';
import { inScope } from './scope.ts';

type CharStates = Record<string, { state?: CharState; text?: string; inSession?: boolean }>;

// Same rules as the original panel: what each pipeline character is doing, from /api/summary.
function deriveCharacters(d: Summary): CharStates {
  const now = Date.now();
  const out: CharStates = {};
  for (const p of ['triage', 'autoimpl'] as const) {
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
  const bare = (n: string) => String(n || '').replace(/^\//, '').split(':').pop() || '';
  const skill = (re: RegExp) => (live.activeSkills || []).find((x) => re.test(bare(x.skill)));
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

export function OfficeView() {
  const ref = useRef<HTMLDivElement>(null);
  const engine = useRef<OfficeEngine | null>(null);
  const ui = useUi();
  const sum = useStore(summaryStore);
  const conv = useStore(consoleStore);
  const md = useStore(mydayStore);
  const uiRef = useRef(ui); uiRef.current = ui;

  // Mount once.
  useEffect(() => {
    if (!ref.current) return;
    const e = createOffice(ref.current, stratisManifest);
    engine.current = e;
    if (e) {
      e.onSelect((id) => {
        uiRef.current.setSelected(id);
        if (id && consoleStore.isRunnable(id)) uiRef.current.openConsole(id);
      });
      e.onLibrary(() => uiRef.current.setLibraryOpen(true));
    }
    return () => { if (e) e.dispose(); engine.current = null; };
  }, []);

  // Characters: base idle text, then the data, Karen's own work, then the chat threads (they win).
  useEffect(() => {
    const e = engine.current; if (!e) return;
    const d = sum.data;
    const merged: CharStates = {};
    for (const [id, c] of Object.entries(e.characters)) if (c.skill) merged[id] = { state: 'idle', text: c.does || '' };
    if (d) Object.assign(merged, sum.simStates || deriveCharacters(d));
    if (md.st && md.st.working) merged.planner = { state: 'working', text: md.st.working.what };
    Object.assign(merged, conv.characterStates());
    for (const [id, s] of Object.entries(merged)) {
      if (id === 'ceo') { e.setBoss({ inSession: !!s.inSession, text: s.text }); continue; }
      e.setState(id, (s.state || 'idle') as CharState, s.text || '');
    }
  });

  // Whiteboard, binders and build light follow the sprint scope.
  useEffect(() => {
    const e = engine.current; const d = sum.data; if (!e || !d) return;
    const counts = { triaged: 0, implemented: 0, failed: 0 };
    d.tickets.filter((t) => inScope(d, ui.scopeMode, t)).forEach((t) => { if (t.phase === 'fallido') counts.failed++; else if (t.phase === 'pr' || t.phase === 'implementado') counts.implemented++; else if (t.phase !== 'nuevo') counts.triaged++; });
    e.setBoard(counts);
    const byStatus: Record<string, number> = {};
    d.specs.filter((s) => inScope(d, ui.scopeMode, s)).forEach((s) => { const k = s.status || 'sin estado'; byStatus[k] = (byStatus[k] || 0) + 1; });
    e.setBooks(byStatus);
    const last = d.counters.autoimpl;
    e.setBuild(last.lastStatus === 'ok' ? 'ok' : last.lastStatus === 'fail' ? 'fail' : null);
  }, [sum.data, ui.scopeMode]);

  // Selection from the panel (Equipo, cards) highlights the character.
  useEffect(() => { if (engine.current) engine.current.select(ui.selected); }, [ui.selected]);
  // Hiding the panel shows the whole office.
  useEffect(() => { if (ui.collapsed && engine.current) engine.current.focusRoom('all'); }, [ui.collapsed]);

  return (
    <div className="office" id="office" ref={ref} aria-label="Oficina en pixel art con los agentes de automatización">
      <div className="office-title">{stratisManifest.name}<small>{stratisManifest.tagline}</small><small className="hint">Arrastra · rueda o pellizco = zoom · doble clic en una sala · Q/E giran</small></div>
    </div>
  );
}
