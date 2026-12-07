// The triage and AutoImpl pipelines, read-only: the triage log (%LOCALAPPDATA%\stratis-triage\triage-YYYY-MM.log,
// one JSON object per line, AutoImpl lines included), the archived AutoImpl runs (run.json / result.json / evidence
// names), triage runs in progress (runs/<KEY>-<stamp>.json) and AutoImpl worktrees (_autoimpl/<KEY>/).
import path from 'node:path';
import type { AutoimplArchive, Counter, OfficeEvent, PrText, Status, Ticket } from '@office/core';
import { listDir, readJson, readText, statOf, sanitize, fixMojibake, iso, parseStamp } from '@office/runner/util';
import { TRIAGE_DIR, TRIAGE_RUNS, AUTOIMPL_RUNS, AUTOIMPL_WT } from './paths.ts';

const TRIAGE_TIMEOUT_MIN = 15; // Invoke-TriagePoll.ps1 -TimeoutMinutes default
const AUTOIMPL_TIMEOUT_MIN = 30; // Invoke-AutoImpl.ps1 -TimeoutMinutes default

/** One line of the triage log. Written by PowerShell scripts, so every field is optional. */
export interface LogLine {
  ts: string; event?: string; key?: string; result?: string; kind?: string; republished?: boolean; preliminar?: boolean;
  slug?: string; branch?: string; files?: number; lines?: number; testsExit?: number; repaired?: boolean; buildExit?: number;
  durationMin?: number; durationSec?: number; numTurns?: number; costUsdEquivalent?: number; publishError?: unknown; wsPushed?: boolean;
  summary?: string; reason?: string; evidence?: string; activatedAt?: string; cap?: number; message?: string; error?: string; exitCode?: number;
}
export type ActiveRun = { pipeline: string; key: string; since: string };
/** A ticket as built from the log, before Jira and the phase are merged in. */
export type LogTicket = Omit<Ticket, 'phase' | 'scope'>;

export function readLogLines(): LogLine[] {
  const files = listDir(TRIAGE_DIR).filter((d) => d.isFile() && /^triage-\d{4}-\d{2}\.log$/.test(d.name)).map((d) => d.name).sort();
  const out: LogLine[] = [];
  for (const f of files) {
    const text = readText(path.join(TRIAGE_DIR, f)) || '';
    for (const raw of text.split(/\r?\n/)) {
      const line = raw.trim(); if (!line) continue;
      try { const o = JSON.parse(fixMojibake(line)); if (o && o.ts) out.push(o); } catch { /* skip malformed */ }
    }
  }
  return out;
}

const TRIAGE_RESULT: Record<string, [Status, string]> = {
  TRIAGE_OK: ['ok', 'Triage completado'], TRIAGE_FOLLOWUP: ['ok', 'Seguimiento publicado'],
  TRIAGE_SKIP: ['info', 'Triage omitido'], TRIAGE_FAIL: ['fail', 'Triage falló'],
  timeout: ['fail', 'Triage excedió el tiempo'], auth_error: ['fail', 'Sesión de Claude expirada'], error: ['fail', 'Triage con error'],
};
const NOTE: Record<string, [Status, string]> = {
  activated: ['info', 'Triage activado'], daily_cap: ['warn', 'Cupo diario alcanzado'],
  skipped_after_failures: ['warn', 'Omitido tras 2 fallas'], jira_unreachable: ['warn', 'Jira no respondió'],
  cycle_error: ['fail', 'Error en el ciclo'], autoimpl_error: ['fail', 'Error al lanzar AutoImpl'],
  alert_failed: ['info', 'No se pudo mostrar la notificación'],
  no_token: ['fail', 'Alerta: falta el token de Jira'], jira_auth_error: ['fail', 'Alerta: Jira rechazó el token'], auth_error: ['fail', 'Alerta: sesión de Claude expirada'],
};
const own = <T>(map: Record<string, T>, k: string | undefined): T | undefined => (k != null && Object.prototype.hasOwnProperty.call(map, k) ? map[k] : undefined);

export function readArchives(): AutoimplArchive[] {
  return listDir(AUTOIMPL_RUNS).filter((d) => d.isDirectory()).map((d): AutoimplArchive | null => {
    const m = /^(SED-\d+)-(\d{14})$/.exec(d.name); if (!m) return null;
    const dir = path.join(AUTOIMPL_RUNS, d.name);
    const run = readJson(path.join(dir, 'run.json'));
    const res = readJson(path.join(dir, 'result.json'));
    const evidence = listDir(path.join(dir, 'evidence')).filter((f) => f.isFile() && /\.(png|txt)$/i.test(f.name)).map((f) => f.name);
    const at = parseStamp(m[2]);
    return {
      id: d.name, key: m[1], archivedAt: at ? iso(at) : null,
      result: run ? run.result : null, reason: run ? sanitize(run.reason) : null,
      summary: sanitize((run && run.summary) || (res && res.summary) || null),
      branch: (run && run.branch) || null, slug: (run && run.slug) || null, kind: (run && run.kind) || (res && res.kind) || null,
      files: run ? run.files : null, lines: run ? run.lines : null, durationMin: run ? run.durationMin : null,
      testsExit: run ? run.testsExit : null, buildExit: run ? run.buildExit : null, repaired: !!(run && run.repaired),
      evidenceText: run ? sanitize(run.evidence) : null, wsPushed: run ? run.wsPushed : null,
      prTitle: res ? sanitize(res.prTitle) : null,
      assumptions: res && Array.isArray(res.assumptions) ? res.assumptions.length : null,
      openQuestions: res && Array.isArray(res.openQuestions) ? res.openQuestions.length : null,
      verifyMode: res && res.verify ? res.verify.mode : null,
      evidenceFiles: evidence,
    };
  }).filter((a): a is AutoimplArchive => !!a).sort((a, b) => (b.archivedAt || '').localeCompare(a.archivedAt || ''));
}

export function buildEvents(lines: LogLine[], archives: AutoimplArchive[]): OfficeEvent[] {
  const events: OfficeEvent[] = [];
  const runTimes = lines.filter((l) => !l.event && l.result === 'auth_error').map((l) => Date.parse(l.ts));
  for (const l of lines) {
    const ts = l.ts;
    if (l.event === 'autoimpl') {
      if (l.republished) { events.push({ ts, pipeline: 'autoimpl', kind: 'note', key: l.key || null, status: 'info', label: 'Comentario republicado en Jira', detail: '', meta: {} }); continue; }
      const status: Status = l.result === 'ok' ? 'ok' : l.result === 'fallido' ? 'fail' : 'info';
      let label = l.result === 'ok' ? 'Implementado' : l.result === 'fallido' ? 'Implementación fallida' : l.result === 'ok-sin-push' ? 'Implementado sin push' : `Resultado: ${l.result}`;
      if (l.preliminar) label += ' (preliminar)';
      const t = Date.parse(ts);
      const arc = archives.find((a) => a.key === l.key && a.archivedAt && t - Date.parse(a.archivedAt) >= -5000 && t - Date.parse(a.archivedAt) < 15 * 60000);
      const meta = {
        slug: l.slug, kind: l.kind, branch: l.branch, files: l.files, lines: l.lines, testsExit: l.testsExit, repaired: l.repaired,
        buildExit: l.buildExit, durationMin: l.durationMin, numTurns: l.numTurns, cost: l.costUsdEquivalent, preliminar: !!l.preliminar,
        publishError: l.publishError ? true : undefined, wsPushed: l.wsPushed,
        assumptions: arc ? arc.assumptions : undefined, openQuestions: arc ? arc.openQuestions : undefined,
        prTitle: arc ? arc.prTitle : undefined, evidenceFiles: arc ? arc.evidenceFiles.length : undefined,
      };
      let detail = sanitize(l.summary || l.reason || '');
      if (l.evidence) detail += (detail ? ' · ' : '') + 'Navegador: ' + sanitize(l.evidence);
      // key stays undefined (left out of the JSON) when the line has none, as the log readers expect.
      events.push({ ts, pipeline: 'autoimpl', kind: 'run', key: l.key as string | null, result: l.result, status, label, detail, meta });
    } else if (l.event) {
      // Alert lines that only repeat a run's auth_error are folded into that run.
      if (l.event === 'auth_error' && runTimes.some((r) => Math.abs(r - Date.parse(ts)) < 5000)) continue;
      const [status, label] = own(NOTE, l.event) || ['info', l.event];
      let detail = '';
      if (l.event === 'activated') detail = `desde ${l.activatedAt}`;
      else if (l.event === 'daily_cap') detail = `cupo: ${l.cap}`;
      else detail = sanitize(l.message || l.error || '');
      events.push({ ts, pipeline: l.event === 'autoimpl_error' ? 'autoimpl' : 'triage', kind: 'note', key: l.key || null, status, label, detail, meta: {} });
    } else if (l.key && l.result) {
      const [status, label] = own(TRIAGE_RESULT, l.result) || ['info', l.result];
      const detail = l.kind === 'followup' ? 'seguimiento de respuestas' : l.kind === 'new' ? 'ticket nuevo' : '';
      events.push({ ts, pipeline: 'triage', kind: 'run', key: l.key, result: l.result, status, label, detail,
        meta: { kind: l.kind, durationSec: l.durationSec, numTurns: l.numTurns, cost: l.costUsdEquivalent, exitCode: l.exitCode } });
    }
  }
  return events.sort((a, b) => Date.parse(b.ts) - Date.parse(a.ts));
}

const STAGE: Record<string, string> = {
  TRIAGE_OK: 'triado', TRIAGE_FOLLOWUP: 'seguimiento', TRIAGE_SKIP: 'omitido', TRIAGE_FAIL: 'triage falló',
  auth_error: 'triage falló', timeout: 'triage falló', error: 'triage falló',
  ok: 'implementado', 'ok-sin-push': 'implementado sin push', fallido: 'implementación falló',
};
export function counters(events: OfficeEvent[]): { triage: Counter; autoimpl: Counter } {
  const now = new Date();
  const today = new Date(now); today.setHours(0, 0, 0, 0);
  const week = new Date(today); week.setDate(week.getDate() - ((week.getDay() + 6) % 7));
  const out = {} as { triage: Counter; autoimpl: Counter };
  for (const p of ['triage', 'autoimpl'] as const) {
    const runs = events.filter((e) => e.pipeline === p && e.kind === 'run');
    const wk = runs.filter((e) => Date.parse(e.ts) >= week.getTime());
    const td = runs.filter((e) => Date.parse(e.ts) >= today.getTime());
    out[p] = {
      today: td.length, todayOk: td.filter((e) => e.status === 'ok').length, todayFail: td.filter((e) => e.status === 'fail').length, week: wk.length,
      ok: wk.filter((e) => e.status === 'ok').length, fail: wk.filter((e) => e.status === 'fail').length, total: runs.length,
      lastTs: runs[0] ? runs[0].ts : null, lastLabel: runs[0] ? runs[0].label : null, lastStatus: runs[0] ? runs[0].status : null,
    };
  }
  return out;
}
export function tickets(events: OfficeEvent[]): LogTicket[] {
  const map = new Map<string, LogTicket>();
  for (const e of [...events].reverse()) {
    if (!e.key || e.kind !== 'run') continue;
    // ts and pipeline are set below; leaving them out here keeps the payload's key order.
    const t: LogTicket = map.get(e.key) || ({ key: e.key, stages: [] } as unknown as LogTicket);
    const stage = own(STAGE, e.result) || (e.result as string);
    t.stage = e.meta && e.meta.preliminar ? `${stage} (preliminar)` : stage;
    t.status = e.status; t.ts = e.ts; t.pipeline = e.pipeline;
    if (!t.stages.includes(stage)) t.stages.push(stage);
    // Only a successful AutoImpl run pushes its branch; a later failure clears it.
    if (e.pipeline === 'autoimpl') t.branch = e.result === 'ok' && e.meta && e.meta.branch ? (e.meta.branch as string) : null;
    if (e.meta && e.meta.slug) t.repo = e.meta.slug as string;
    if (e.pipeline === 'autoimpl' && e.result === 'ok' && e.meta && e.meta.prTitle) t.prTitle = e.meta.prTitle as string;
    map.set(e.key, t);
  }
  return [...map.values()].sort((a, b) => Date.parse(b.ts) - Date.parse(a.ts));
}

export function activeRuns(lines: LogLine[]): ActiveRun[] {
  const now = Date.now();
  const active: ActiveRun[] = [];
  // Triage: a runs/<KEY>-<stamp>.json whose run has not been logged yet and is still within the timeout.
  for (const d of listDir(TRIAGE_RUNS)) {
    const m = /^(SED-\d+)-(\d{8}-\d{6})\.json$/.exec(d.name); if (!m) continue;
    const started = parseStamp(m[2]); if (!started) continue;
    if (now - started.getTime() > (TRIAGE_TIMEOUT_MIN + 2) * 60000) continue;
    const logged = lines.some((l) => !l.event && l.key === m[1] && Date.parse(l.ts) >= started.getTime() - 1000);
    if (!logged) active.push({ pipeline: 'triage', key: m[1], since: iso(started) });
  }
  // AutoImpl: disposable worktree folder _autoimpl/<KEY>/ exists (removed when the run ends).
  for (const d of listDir(AUTOIMPL_WT)) {
    if (!d.isDirectory() || !/^SED-\d+$/.test(d.name)) continue;
    const st = statOf(path.join(AUTOIMPL_WT, d.name));
    if (st && now - st.mtimeMs < (AUTOIMPL_TIMEOUT_MIN + 15) * 60000) active.push({ pipeline: 'autoimpl', key: d.name, since: iso(st.mtime) });
  }
  return active;
}

export function getRuns() {
  const lines = readLogLines();
  const archives = readArchives();
  return { lines, archives, events: buildEvents(lines, archives), active: activeRuns(lines) };
}

// PR text of the latest successful AutoImpl run of a key (result.json). Links are kept; local paths and emails are not.
export function getPr(key: string): PrText | null {
  const dirs = listDir(AUTOIMPL_RUNS).filter((d) => d.isDirectory() && d.name.startsWith(key + '-') && /^SED-\d+-\d{14}$/.test(d.name)).map((d) => d.name).sort().reverse();
  for (const d of dirs) {
    const run = readJson(path.join(AUTOIMPL_RUNS, d, 'run.json'));
    const res = readJson(path.join(AUTOIMPL_RUNS, d, 'result.json'));
    if (!res || !res.prTitle || (run && run.result !== 'ok')) continue;
    const clean = (s: unknown) => String(s || '').replace(/[A-Za-z]:\\[^\s'"`]*/g, '[ruta local]').replace(/[\w.+-]+@[\w-]+\.[\w.]+/g, '[correo]');
    return { key, branch: (run && run.branch) || null, title: clean(res.prTitle), description: clean(res.prDescription) };
  }
  return null;
}
