// Automation switches: the scheduled task \Stratis\Stratis Triage (pause/resume) and the AutoImpl `enabled` flag
// (renamed to enabled.paused, never deleted). Every action is appended to
// %LOCALAPPDATA%\stratis-office\automation-actions.log.
import fs from 'node:fs';
import path from 'node:path';
import type { ActionLog, Summary, TaskInfo } from '@office/core';
import { readText, sanitize, iso, runPs } from '@office/runner/util';
import { OFFICE_DIR, AUTOIMPL_DIR, POLL_SCRIPT, REGISTER_SCRIPT } from './paths.ts';

const TASK_PATH = '\\Stratis\\'; const TASK_NAME = 'Stratis Triage';
const AUTOIMPL_FLAG = path.join(AUTOIMPL_DIR, 'enabled');
const AUTOIMPL_PAUSED = path.join(AUTOIMPL_DIR, 'enabled.paused');
const ACTIONS_LOG = path.join(OFFICE_DIR, 'automation-actions.log');
export const TASK_EVERY_MS = 60000;
const task: TaskInfo = { state: 'desconocido', next: null, last: null, lastResult: null, at: null };
// Fixed command strings only: no user input ever reaches PowerShell.
const PS_TASK_INFO = `$t = Get-ScheduledTask -TaskPath '${TASK_PATH}' -TaskName '${TASK_NAME}' -ErrorAction SilentlyContinue; ` +
  "if (-not $t) { '{\"missing\":true}' } else { $i = $t | Get-ScheduledTaskInfo; " +
  "$f = { param($d) if ($d -and $d.Year -gt 2000) { $d.ToString('o') } else { $null } }; " +
  "[pscustomobject]@{ state = [string]$t.State; next = (& $f $i.NextRunTime); last = (& $f $i.LastRunTime); result = $i.LastTaskResult } | ConvertTo-Json -Compress }";
export type Target = 'triage' | 'autoimpl';
export type Action = 'pause' | 'resume';
const PS_TASK_SET: Record<Action, string> = {
  pause: `Disable-ScheduledTask -TaskPath '${TASK_PATH}' -TaskName '${TASK_NAME}' -ErrorAction Stop | Out-Null`,
  resume: `Enable-ScheduledTask -TaskPath '${TASK_PATH}' -TaskName '${TASK_NAME}' -ErrorAction Stop | Out-Null`,
};
const TASK_RESULT: Record<number, string> = { 0: 'ok', 267009: 'en curso', 267011: 'nunca corrió', 267014: 'detenido' };

export async function pollTask(): Promise<void> {
  if (process.platform !== 'win32') { Object.assign(task, { state: 'no disponible', at: iso(new Date()) }); return; }
  const r = await runPs(PS_TASK_INFO);
  try {
    const o = JSON.parse(r.out.trim());
    if (o.missing) Object.assign(task, { state: 'sin registrar', next: null, last: null, lastResult: null });
    else Object.assign(task, { state: o.state, next: o.next ? iso(new Date(o.next)) : null, last: o.last ? iso(new Date(o.last)) : null, lastResult: TASK_RESULT[o.result] || `código ${o.result}` });
  } catch { Object.assign(task, { state: 'desconocido' }); }
  task.at = iso(new Date());
}
function scheduleInfo() {
  const reg = readText(REGISTER_SCRIPT) || ''; const poll = readText(POLL_SCRIPT) || '';
  const num = (src: string, name: string, def: number) => { const m = new RegExp(`\\[int\\]\\$${name}\\s*=\\s*(\\d+)`).exec(src); return m ? Number(m[1]) : def; };
  const at = /\[string\]\$StartAt\s*=\s*'(\d{1,2}:\d{2})'/.exec(reg);
  return { intervalMin: num(reg, 'IntervalMinutes', 10), startAt: at ? at[1] : '08:00', startHour: num(poll, 'StartHour', 8), endHour: num(poll, 'EndHour', 18), days: 'L–V' };
}
function readLastAction(): ActionLog | null {
  const text = readText(ACTIONS_LOG); if (!text) return null;
  const last = text.trim().split(/\r?\n/).pop() as string;
  try { return JSON.parse(last); } catch { return null; }
}
function lastActionFor(target: Target): ActionLog | null {
  const text = readText(ACTIONS_LOG); if (!text) return null;
  const lines = text.trim().split(/\r?\n/).reverse();
  for (const l of lines) { try { const o = JSON.parse(l); if (o.target === target && o.result === 'ok') return o; } catch { /* skip */ } }
  return null;
}
export function logAction(target: Target, action: Action, result: string, error?: string): void {
  try { fs.mkdirSync(OFFICE_DIR, { recursive: true }); fs.appendFileSync(ACTIONS_LOG, JSON.stringify({ ts: iso(new Date()), target, action, result, error: error || undefined }) + '\n'); } catch { /* best effort */ }
}
function autoimplState() {
  const enabled = fs.existsSync(AUTOIMPL_FLAG);
  return { enabled, paused: !enabled && fs.existsSync(AUTOIMPL_PAUSED) };
}
export async function setAutomation(target: Target, action: Action): Promise<{ ok: true } | { ok: false; error: string }> {
  if (target === 'triage') {
    if (process.platform !== 'win32') return { ok: false, error: 'solo en Windows' };
    const r = await runPs(PS_TASK_SET[action]);
    await pollTask();
    if (!r.ok) return { ok: false, error: /acceso|access/i.test(r.err) ? 'acceso denegado' : sanitize(r.err.split(/\r?\n/).find((l) => l.trim()) || 'no se pudo cambiar la tarea').slice(0, 160) };
    return { ok: true };
  }
  // autoimpl: rename the flag; never delete it.
  try {
    if (action === 'pause') {
      if (fs.existsSync(AUTOIMPL_FLAG)) { if (fs.existsSync(AUTOIMPL_PAUSED)) fs.unlinkSync(AUTOIMPL_PAUSED); fs.renameSync(AUTOIMPL_FLAG, AUTOIMPL_PAUSED); }
    } else if (!fs.existsSync(AUTOIMPL_FLAG)) {
      if (fs.existsSync(AUTOIMPL_PAUSED)) fs.renameSync(AUTOIMPL_PAUSED, AUTOIMPL_FLAG);
      else { fs.mkdirSync(AUTOIMPL_DIR, { recursive: true }); fs.writeFileSync(AUTOIMPL_FLAG, ''); }
    }
    return { ok: true };
  } catch (e) { return { ok: false, error: (e as NodeJS.ErrnoException)?.code === 'EPERM' ? 'acceso denegado' : 'no se pudo renombrar el archivo' }; }
}

export function automation(): Summary['automation'] {
  return {
    triage: { ...task, schedule: scheduleInfo(), lastAction: lastActionFor('triage') },
    autoimpl: { ...autoimplState(), lastAction: lastActionFor('autoimpl') },
    dailyCap: Number((/\[int\]\$DailyCap\s*=\s*(\d+)/.exec(readText(POLL_SCRIPT) || '') || [0, 10])[1]),
    lastAction: readLastAction(),
  };
}
