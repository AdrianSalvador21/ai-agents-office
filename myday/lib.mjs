// Mi día — shared helpers: local paths, dates, Jira REST (DPAPI token) and the claude CLI.
// Everything Mi día stores lives under %LOCALAPPDATA%\stratis-office (outside the repo).
import fs from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import { execFile } from 'node:child_process';

export const HERE = path.dirname(fileURLToPath(import.meta.url));
import { STRATIS_ROOT } from '../config.mjs';
export const ROOT = STRATIS_ROOT; // the Stratis workspace (features/, scripts/, repositories/)
export const LOCAL = process.env.LOCALAPPDATA || path.join(process.env.USERPROFILE || '', 'AppData', 'Local');
export const OFFICE_DIR = path.join(LOCAL, 'stratis-office');
export const MYDAY_DIR = path.join(OFFICE_DIR, 'myday');
export const DAILY_DIR = path.join(OFFICE_DIR, 'daily');
export const HOURS_DIR = path.join(MYDAY_DIR, 'hours');
export const BRIEF_DIR = path.join(MYDAY_DIR, 'briefing');
export const TRIAGE_DIR = path.join(LOCAL, 'stratis-triage');
const TOKEN_FILE = path.join(TRIAGE_DIR, 'jira-token.xml');
const POLL_SCRIPT = path.join(ROOT, 'scripts', 'triage', 'Invoke-TriagePoll.ps1');

// ---------------------------------------------------------------- the user's working day (fixed by the user)
export const DAY = {
  dailyKey: 'SSM-146', meetingKey: 'SSM-146',
  dailyStart: '09:30', dailyEnd: '09:45', workEnd: '17:30',
  totalMin: 8 * 60, slotMin: 15, maxTickets: 4, minBlockMin: 30,
};

// ---------------------------------------------------------------- files
export const readText = (p) => { try { return fs.readFileSync(p, 'utf8').replace(/^﻿/, ''); } catch { return null; } };
export const readJson = (p) => { const t = readText(p); if (!t) return null; try { return JSON.parse(t); } catch { return null; } };
export function writeText(p, text) {
  fs.mkdirSync(path.dirname(p), { recursive: true });
  const tmp = p + '.tmp';
  fs.writeFileSync(tmp, text, 'utf8');
  fs.renameSync(tmp, p);
}
export const writeJson = (p, obj) => writeText(p, JSON.stringify(obj, null, 2));
export const listDir = (p) => { try { return fs.readdirSync(p, { withFileTypes: true }); } catch { return []; } };
export function logAction(obj) {
  try { fs.mkdirSync(MYDAY_DIR, { recursive: true }); fs.appendFileSync(path.join(MYDAY_DIR, 'myday.log'), JSON.stringify({ ts: iso(new Date()), ...obj }) + '\n'); } catch { /* best effort */ }
}

// ---------------------------------------------------------------- dates (local time)
const p2 = (n) => String(n).padStart(2, '0');
export const ymd = (d) => `${d.getFullYear()}-${p2(d.getMonth() + 1)}-${p2(d.getDate())}`;
export const isYmd = (s) => /^\d{4}-\d{2}-\d{2}$/.test(String(s || ''));
export function parseYmd(s) { const [y, m, d] = s.split('-').map(Number); return new Date(y, m - 1, d); }
export function at(dateStr, hhmm) { const d = parseYmd(dateStr); const [h, m] = hhmm.split(':').map(Number); d.setHours(h, m, 0, 0); return d; }
export function addDays(dateStr, n) { const d = parseYmd(dateStr); d.setDate(d.getDate() + n); return ymd(d); }
export const isWeekday = (dateStr) => { const w = parseYmd(dateStr).getDay(); return w >= 1 && w <= 5; };
export function prevWorkday(dateStr) { let d = addDays(dateStr, -1); while (!isWeekday(d)) d = addDays(d, -1); return d; }
export const hhmm = (d) => `${d.getHours()}:${p2(d.getMinutes())}`;
export function iso(d) {
  const off = -d.getTimezoneOffset(); const sign = off >= 0 ? '+' : '-';
  return `${ymd(d)}T${p2(d.getHours())}:${p2(d.getMinutes())}:${p2(d.getSeconds())}${sign}${p2(Math.floor(Math.abs(off) / 60))}:${p2(Math.abs(off) % 60)}`;
}
// Jira worklog "started": 2026-12-07T09:45:00.000-0600
export const jiraStarted = (d) => iso(d).replace(/:(\d{2})([+-]\d{2}):(\d{2})$/, ':$1.000$2$3');
const MONTHS = ['ene', 'feb', 'mar', 'abr', 'may', 'jun', 'jul', 'ago', 'sep', 'oct', 'nov', 'dic'];
const WEEKDAYS = ['dom', 'lun', 'mar', 'mié', 'jue', 'vie', 'sáb'];
export function dayLabel(dateStr) { const d = parseYmd(dateStr); return `${WEEKDAYS[d.getDay()]} ${d.getDate()} ${MONTHS[d.getMonth()]}`; }
export const fmtMin = (m) => (m >= 60 ? `${Math.floor(m / 60)} h${m % 60 ? ' ' + p2(m % 60) : ''}` : `${m} min`);

// ---------------------------------------------------------------- text
export function sanitize(s) {
  if (s == null) return s;
  return String(s)
    .replace(/\[([^\]]+)\]\([^)]*\)/g, '$1')
    .replace(/https?:\/\/\S+/g, '[enlace]')
    .replace(/[A-Za-z]:\\[^\s'"]*/g, '[ruta local]')
    .replace(/[\w.+-]+@[\w-]+\.[\w.]+/g, '[correo]');
}
export const KEY_RE = /\b(SED|SSM|SSU)-(\d{1,6})\b/gi;
export const keysIn = (s) => [...new Set([...String(s || '').matchAll(KEY_RE)].map((m) => `${m[1].toUpperCase()}-${m[2]}`))];

// ---------------------------------------------------------------- processes
export function run(file, args, opts = {}) {
  return new Promise((resolve) => {
    execFile(file, args, { windowsHide: true, timeout: opts.timeout || 30000, maxBuffer: 8 * 1024 * 1024, cwd: opts.cwd }, (err, stdout, stderr) => {
      resolve({ ok: !err, out: String(stdout || ''), err: String(stderr || (err && err.message) || '') });
    });
  });
}
export function findClaude() {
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
let auth = null; let me = null;
export function jiraBase() {
  const m = /\$JiraBase\s*=\s*'(https:\/\/[^']+)'/.exec(readText(POLL_SCRIPT) || '');
  return m ? m[1] : null;
}
async function loadAuth() {
  if (!fs.existsSync(TOKEN_FILE)) return null;
  const ps = "$ErrorActionPreference='Stop'; $c = Import-Clixml -Path (Join-Path $env:LOCALAPPDATA 'stratis-triage\\jira-token.xml'); " +
    "$p = '{0}:{1}' -f $c.UserName, $c.GetNetworkCredential().Password; [Console]::Out.Write([Convert]::ToBase64String([Text.Encoding]::UTF8.GetBytes($p)))";
  const r = await run('powershell.exe', ['-NoProfile', '-NonInteractive', '-Command', ps], { timeout: 20000 });
  const v = r.out.trim();
  return r.ok && /^[A-Za-z0-9+/=]{8,}$/.test(v) ? v : null;
}
export class JiraError extends Error { constructor(status, msg) { super(msg || `Jira ${status}`); this.status = status; } }
export async function jira(pathq, { method = 'GET', body } = {}) {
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
export async function myself() { if (!me) me = await jira('/rest/api/3/myself'); return me; }
export async function search(jql, fields = 'summary,status,issuetype,parent', max = 100) {
  const j = await jira(`/rest/api/3/search/jql?jql=${encodeURIComponent(jql)}&fields=${fields}&maxResults=${max}`);
  return (j.issues || []).map((it) => {
    const f = it.fields || {};
    return {
      key: it.key, summary: sanitize(String(f.summary || '').slice(0, 160)), status: f.status ? f.status.name : null,
      category: f.status && f.status.statusCategory ? f.status.statusCategory.key : null,
      type: f.issuetype ? f.issuetype.name : null, parent: f.parent ? f.parent.key : null,
    };
  });
}
// ADF paragraph for worklog comments (REST v3 rejects plain strings).
export const adf = (text) => ({ type: 'doc', version: 1, content: [{ type: 'paragraph', content: [{ type: 'text', text }] }] });
