// Mi día — shared helpers: local paths, dates, Jira REST (DPAPI token) and the claude CLI.
// Everything Mi día stores lives under %LOCALAPPDATA%\stratis-office (outside the repo).
import fs from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import { execFile } from 'node:child_process';
import { ROOT as STRATIS_ROOT, LOCAL, OFFICE_DIR, TRIAGE_DIR, POLL_SCRIPT } from '../paths.ts';

export const HERE = path.dirname(fileURLToPath(import.meta.url));
export const ROOT = STRATIS_ROOT; // the Stratis workspace (features/, scripts/, repositories/)
export { LOCAL, OFFICE_DIR, TRIAGE_DIR };
export const MYDAY_DIR = path.join(OFFICE_DIR, 'myday');
export const DAILY_DIR = path.join(OFFICE_DIR, 'daily');
export const HOURS_DIR = path.join(MYDAY_DIR, 'hours');
export const BRIEF_DIR = path.join(MYDAY_DIR, 'briefing');
/** While this file exists the scheduled task does nothing (toggled from the panel). */
export const PAUSED = path.join(MYDAY_DIR, 'paused');
const TOKEN_FILE = path.join(TRIAGE_DIR, 'jira-token.xml');

// ---------------------------------------------------------------- the user's working day (fixed by the user)
export const DAY = {
  dailyKey: 'SSM-146', meetingKey: 'SSM-146',
  dailyStart: '09:30', dailyEnd: '09:45', workEnd: '17:30',
  totalMin: 8 * 60, slotMin: 15, maxTickets: 4, minBlockMin: 30,
};

// ---------------------------------------------------------------- files
export const readText = (p: string): string | null => { try { return fs.readFileSync(p, 'utf8').replace(/^﻿/, ''); } catch { return null; } };
// Parsed local JSON written by Mi día itself (or by hand): callers know its shape.
export const readJson = (p: string): any => { const t = readText(p); if (!t) return null; try { return JSON.parse(t); } catch { return null; } };
export function writeText(p: string, text: string): void {
  fs.mkdirSync(path.dirname(p), { recursive: true });
  const tmp = p + '.tmp';
  fs.writeFileSync(tmp, text, 'utf8');
  fs.renameSync(tmp, p);
}
export const writeJson = (p: string, obj: unknown): void => writeText(p, JSON.stringify(obj, null, 2));
export const listDir = (p: string): fs.Dirent[] => { try { return fs.readdirSync(p, { withFileTypes: true }); } catch { return []; } };
export function logAction(obj: Record<string, unknown>): void {
  try { fs.mkdirSync(MYDAY_DIR, { recursive: true }); fs.appendFileSync(path.join(MYDAY_DIR, 'myday.log'), JSON.stringify({ ts: iso(new Date()), ...obj }) + '\n'); } catch { /* best effort */ }
}

// ---------------------------------------------------------------- dates (local time)
const p2 = (n: number) => String(n).padStart(2, '0');
export const ymd = (d: Date): string => `${d.getFullYear()}-${p2(d.getMonth() + 1)}-${p2(d.getDate())}`;
export const isYmd = (s: unknown): s is string => /^\d{4}-\d{2}-\d{2}$/.test(String(s || ''));
export function parseYmd(s: string): Date { const [y, m, d] = s.split('-').map(Number); return new Date(y, m - 1, d); }
export function at(dateStr: string, hhmm: string): Date { const d = parseYmd(dateStr); const [h, m] = hhmm.split(':').map(Number); d.setHours(h, m, 0, 0); return d; }
export function addDays(dateStr: string, n: number): string { const d = parseYmd(dateStr); d.setDate(d.getDate() + n); return ymd(d); }
export const isWeekday = (dateStr: string): boolean => { const w = parseYmd(dateStr).getDay(); return w >= 1 && w <= 5; };
export function prevWorkday(dateStr: string): string { let d = addDays(dateStr, -1); while (!isWeekday(d)) d = addDays(d, -1); return d; }
export const hhmm = (d: Date): string => `${d.getHours()}:${p2(d.getMinutes())}`;
export function iso(d: Date): string {
  const off = -d.getTimezoneOffset(); const sign = off >= 0 ? '+' : '-';
  return `${ymd(d)}T${p2(d.getHours())}:${p2(d.getMinutes())}:${p2(d.getSeconds())}${sign}${p2(Math.floor(Math.abs(off) / 60))}:${p2(Math.abs(off) % 60)}`;
}
// Jira worklog "started": 2026-12-07T09:45:00.000-0600
export const jiraStarted = (d: Date): string => iso(d).replace(/:(\d{2})([+-]\d{2}):(\d{2})$/, ':$1.000$2$3');
const MONTHS = ['ene', 'feb', 'mar', 'abr', 'may', 'jun', 'jul', 'ago', 'sep', 'oct', 'nov', 'dic'];
const WEEKDAYS = ['dom', 'lun', 'mar', 'mié', 'jue', 'vie', 'sáb'];
export function dayLabel(dateStr: string): string { const d = parseYmd(dateStr); return `${WEEKDAYS[d.getDay()]} ${d.getDate()} ${MONTHS[d.getMonth()]}`; }
export const fmtMin = (m: number): string => (m >= 60 ? `${Math.floor(m / 60)} h${m % 60 ? ' ' + p2(m % 60) : ''}` : `${m} min`);

// ---------------------------------------------------------------- text
// Mi día's variant of the runner's sanitize (no company-host rule): drops links, local paths and emails.
export function sanitize(s: string): string;
export function sanitize(s: string | null | undefined): string | null | undefined;
export function sanitize(s: string | null | undefined): string | null | undefined {
  if (s == null) return s;
  return String(s)
    .replace(/\[([^\]]+)\]\([^)]*\)/g, '$1')
    .replace(/https?:\/\/\S+/g, '[enlace]')
    .replace(/[A-Za-z]:\\[^\s'"]*/g, '[ruta local]')
    .replace(/[\w.+-]+@[\w-]+\.[\w.]+/g, '[correo]');
}
export const KEY_RE = /\b(SED|SSM|SSU)-(\d{1,6})\b/gi;
export const keysIn = (s: unknown): string[] => [...new Set([...String(s || '').matchAll(KEY_RE)].map((m) => `${m[1].toUpperCase()}-${m[2]}`))];

// ---------------------------------------------------------------- processes
export interface RunResult { ok: boolean; out: string; err: string }
export function run(file: string, args: string[], opts: { timeout?: number; cwd?: string } = {}): Promise<RunResult> {
  return new Promise((resolve) => {
    execFile(file, args, { windowsHide: true, timeout: opts.timeout || 30000, maxBuffer: 8 * 1024 * 1024, cwd: opts.cwd }, (err, stdout, stderr) => {
      resolve({ ok: !err, out: String(stdout || ''), err: String(stderr || (err && err.message) || '') });
    });
  });
}
export function findClaude(): string | null {
  if (process.env.CLAUDE_BIN && fs.existsSync(process.env.CLAUDE_BIN)) return process.env.CLAUDE_BIN;
  const npmExe = path.join(process.env.APPDATA || '', 'npm', 'node_modules', '@anthropic-ai', 'claude-code', 'bin', 'claude.exe');
  if (fs.existsSync(npmExe)) return npmExe;
  for (const dir of String(process.env.PATH || '').split(path.delimiter)) {
    for (const n of ['claude.exe', 'claude']) { const p = path.join(dir, n); try { if (fs.statSync(p).isFile()) return p; } catch { /* next */ } }
  }
  return null;
}

// ---------------------------------------------------------------- Jira REST
// Same DPAPI credential the triage uses (Set-TriageToken.ps1). The Basic value stays in memory: never logged,
// never written, never sent anywhere but the Jira site read from Invoke-TriagePoll.ps1.
let auth: string | null = null; let me: { accountId: string } | null = null;
export function jiraBase(): string | null {
  const m = /\$JiraBase\s*=\s*'(https:\/\/[^']+)'/.exec(readText(POLL_SCRIPT) || '');
  return m ? m[1] : null;
}
async function loadAuth(): Promise<string | null> {
  if (!fs.existsSync(TOKEN_FILE)) return null;
  const ps = "$ErrorActionPreference='Stop'; $c = Import-Clixml -Path (Join-Path $env:LOCALAPPDATA 'stratis-triage\\jira-token.xml'); " +
    "$p = '{0}:{1}' -f $c.UserName, $c.GetNetworkCredential().Password; [Console]::Out.Write([Convert]::ToBase64String([Text.Encoding]::UTF8.GetBytes($p)))";
  const r = await run('powershell.exe', ['-NoProfile', '-NonInteractive', '-Command', ps], { timeout: 20000 });
  const v = r.out.trim();
  return r.ok && /^[A-Za-z0-9+/=]{8,}$/.test(v) ? v : null;
}
export class JiraError extends Error {
  status: number;
  constructor(status: number, msg?: string) { super(msg || `Jira ${status}`); this.status = status; }
}
export async function jira(pathq: string, { method = 'GET', body }: { method?: string; body?: unknown } = {}): Promise<any> {
  const base = jiraBase(); if (!base) throw new JiraError(0, 'sin sitio de Jira');
  if (!auth) auth = await loadAuth();
  if (!auth) throw new JiraError(0, 'sin token de Jira');
  const r = await fetch(base + pathq, {
    method, body: body ? JSON.stringify(body) : undefined, signal: AbortSignal.timeout(25000),
    headers: { Authorization: 'Basic ' + auth, Accept: 'application/json', ...(body ? { 'Content-Type': 'application/json' } : {}) },
  });
  if (r.status === 401 || r.status === 403) auth = null;
  if (!r.ok) throw new JiraError(r.status);
  return r.status === 204 ? null : r.json();
}
export async function myself(): Promise<{ accountId: string }> { if (!me) me = await jira('/rest/api/3/myself'); return me!; }
export interface SearchIssue { key: string; summary: string; status: string | null; category: string | null; type: string | null; parent: string | null }
export async function search(jql: string, fields = 'summary,status,issuetype,parent', max = 100): Promise<SearchIssue[]> {
  const j = await jira(`/rest/api/3/search/jql?jql=${encodeURIComponent(jql)}&fields=${fields}&maxResults=${max}`);
  return (j.issues || []).map((it: any): SearchIssue => {
    const f = it.fields || {};
    return {
      key: it.key, summary: sanitize(String(f.summary || '').slice(0, 160)), status: f.status ? f.status.name : null,
      category: f.status && f.status.statusCategory ? f.status.statusCategory.key : null,
      type: f.issuetype ? f.issuetype.name : null, parent: f.parent ? f.parent.key : null,
    };
  });
}
// ADF paragraph for worklog comments (REST v3 rejects plain strings).
export const adf = (text: string) => ({ type: 'doc', version: 1, content: [{ type: 'paragraph', content: [{ type: 'text', text }] }] });
