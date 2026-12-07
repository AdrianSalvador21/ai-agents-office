// Specs of the workspace (features/**/spec.md): header fields, acceptance criteria and the latest Validation pass.
// Parsed once per file version (mtime cache).
import path from 'node:path';
import type { Spec } from '@office/core';
import { listDir, readText, statOf, sanitize, iso } from '@office/runner/util';
import { ROOT, FEATURES } from './paths.ts';

/** A spec as parsed from its file; jiraStatus and scope are added by the summary. */
export type ParsedSpec = Omit<Spec, 'jiraStatus' | 'scope'>;

const specCache = new Map<string, { mtimeMs: number; spec: ParsedSpec }>();
function findSpecs(dir: string, acc: string[] = []): string[] {
  for (const d of listDir(dir)) {
    const p = path.join(dir, d.name);
    if (d.isDirectory()) { if (d.name !== 'node_modules' && !d.name.startsWith('.')) findSpecs(p, acc); }
    else if (d.name === 'spec.md') acc.push(p);
  }
  return acc;
}
// Text of a "## <heading>" section (up to the next "## ").
function h2Section(full: string, re: RegExp): string | null {
  const lines = full.split(/\r?\n/); const out: string[] = []; let on = false;
  for (const l of lines) {
    if (/^##\s/.test(l)) { if (on) break; on = re.test(l); continue; }
    if (on) out.push(l);
  }
  return on || out.length ? out.join('\n') : null;
}
function acceptance(full: string): Spec['criteria'] {
  const sec = h2Section(full, /^##\s+(Acceptance criteria|Criterios de aceptaci[oó]n)\s*$/i) || full;
  const done = (sec.match(/^\s*[-*]\s+\[[xX]\]/gm) || []).length;
  const open = (sec.match(/^\s*[-*]\s+\[ \]/gm) || []).length;
  return done + open ? { done, total: done + open } : null;
}
// Latest "### Pass YYYY-MM-DD" under "## Validation": counts the ✅ / ⚠️ / ❌ rows of its table.
function latestValidation(full: string): Spec['validation'] {
  const sec = h2Section(full, /^##\s+Validation\b/i); if (!sec) return null;
  const passes = [...sec.matchAll(/^###\s+Pass\s+(\d{4}-\d{2}-\d{2})[^\n]*$/gm)];
  if (!passes.length) return null;
  const last = passes[passes.length - 1];
  const rest = sec.slice(last.index! + last[0].length);
  const body = rest.split(/^###\s/m)[0];
  let ok = 0, warn = 0, fail = 0;
  for (const l of body.split(/\r?\n/)) {
    if (!/^\s*\|/.test(l) || /^\s*\|[\s:|-]+\|\s*$/.test(l)) continue;
    if (/❌/.test(l)) fail++; else if (/⚠/.test(l)) warn++; else if (/✅/.test(l)) ok++;
  }
  return ok + warn + fail ? { date: last[1], ok, warn, fail, total: ok + warn + fail } : null;
}
// Progress label/% , next action and group, from status + criteria + validation.
function specDerived(s: Pick<Spec, 'status' | 'criteria' | 'validation'>): Pick<Spec, 'progress' | 'pct' | 'next' | 'group'> {
  const v = s.validation; const c = s.criteria;
  let progress: string, pct: number;
  if (v) {
    pct = Math.round((v.ok / v.total) * 100);
    progress = v.warn + v.fail === 0 ? 'validación completa' : `validación ${v.ok} ✓${v.warn ? ` · ${v.warn} ⚠` : ''}${v.fail ? ` · ${v.fail} ✗` : ''}`;
  } else if (s.status === 'Draft') { progress = 'por aprobar'; pct = 0; }
  else if (c) { progress = `criterios ${c.done}/${c.total}`; pct = Math.round((c.done / c.total) * 100); }
  else { progress = 'sin criterios'; pct = 0; }
  let next: string | null = null;
  if (s.status === 'Draft') next = 'Revisar y aprobar';
  else if (s.status === 'Approved' || s.status === 'In review') next = !v ? 'Implementar' : v.warn + v.fail > 0 || (c && c.done < c.total) ? 'Continuar impl.' : 'Ver validación';
  else if (s.status === 'Implemented') next = v ? 'Ver validación' : null;
  const group = s.status === 'Draft' ? 'borradores' : s.status === 'Implemented' ? 'implementados' : s.status === 'Obsolete' ? 'obsoletos' : 'activos';
  return { progress, pct, next, group };
}
function parseSpec(file: string): ParsedSpec | null {
  const st = statOf(file); if (!st) return null;
  const cached = specCache.get(file);
  if (cached && cached.mtimeMs === st.mtimeMs) return cached.spec;
  const full = (readText(file) || '').slice(0, 400000);
  const text = full.slice(0, 20000);
  const rel = path.relative(ROOT, file).split(path.sep).join('/');
  const parts = rel.split('/');
  const discipline = parts[1] || '';
  const keyDirs = parts.slice(2, -1).filter((s) => /^(SED|LEGACY)-\d+/i.test(s));
  const keyDir = keyDirs[keyDirs.length - 1] || parts[parts.length - 2];
  const key = (/^((?:SED|LEGACY)-\d+)/i.exec(keyDir) || [null, keyDir])[1]!.toUpperCase();
  const field = (name: string) => { const m = new RegExp(`^>\\s*\\*\\*${name}:\\*\\*\\s*(.+?)\\s*$`, 'mi').exec(text); return m ? m[1].trim() : null; };
  const h1 = /^#\s+(.+)$/m.exec(text);
  let title = h1 ? h1[1].trim() : null;
  if (title) title = title.replace(/^(SPEC|FEATURE)\s+[\w-]+\s+—\s+/i, '').replace(/^(SED|LEGACY)-\d+\s+—\s+/i, '');
  const statusRaw = field('Status');
  const status = statusRaw ? statusRaw.split(/\s+[—(]|\s+-\s/)[0].replace(/[*`]/g, '').trim() : null;
  const exp = /^\|\s*Resultado esperado\s*\|\s*(.+?)\s*\|/mi.exec(text);
  const jiraRaw = field('Jira');
  const jm = jiraRaw ? /\b(SED-\d+)\b/i.exec(jiraRaw) : null;
  const jira = jm ? jm[1].toUpperCase() : /^SED-\d+$/.test(key) ? key : null;
  const br = (field('Branch') || '').replace(/[`*]/g, '').trim().split(/\s+/)[0];
  const branch = br && /^[\w.\/-]+$/.test(br) && /\//.test(br) ? br : null;
  const criteria = acceptance(full);
  const validation = latestValidation(full);
  const base = {
    key, discipline, folder: parts[parts.length - 2], path: rel, title: sanitize(title), status, statusRaw: sanitize(statusRaw),
    date: field('Date'), objective: sanitize(field('Objective')), expected: exp ? sanitize(exp[1]) : null,
    mtime: iso(st.mtime), subtask: parts.includes('subtasks') || keyDirs.length > 1,
    jira, branch, criteria, validation,
    parentKey: keyDirs.length > 1 ? (/^((?:SED|LEGACY)-\d+)/i.exec(keyDirs[0]) || [null, null])[1]!.toUpperCase() : null,
  };
  const spec: ParsedSpec = Object.assign(base, specDerived(base));
  specCache.set(file, { mtimeMs: st.mtimeMs, spec });
  return spec;
}
export const getSpecs = (): ParsedSpec[] => findSpecs(FEATURES).map(parseSpec).filter((s): s is ParsedSpec => !!s);
