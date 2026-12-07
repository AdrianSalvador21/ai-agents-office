// Shared helpers of the runner and of the businesses it hosts: tolerant file reads, text sanitizing, local-time
// stamps and fixed PowerShell commands. None of them throws on a missing or unreadable file.
import fs from 'node:fs';
import path from 'node:path';
import { execFile } from 'node:child_process';
import type { IncomingMessage, ServerResponse } from 'node:http';

export const LOCAL = process.env.LOCALAPPDATA || path.join(process.env.USERPROFILE || '', 'AppData', 'Local');

// ---------------------------------------------------------------- files
export const readText = (p: string): string | null => {
  try { return fs.readFileSync(p, 'utf8').replace(/^﻿/, ''); } catch { return null; }
};
// Parsed external JSON: the shape is whatever the file holds, so callers narrow it.
export const readJson = (p: string): any => {
  const t = readText(p); if (!t) return null;
  try { return JSON.parse(t); } catch { return null; }
};
export const statOf = (p: string): fs.Stats | null => { try { return fs.statSync(p); } catch { return null; } };
export const listDir = (p: string): fs.Dirent[] => { try { return fs.readdirSync(p, { withFileTypes: true }); } catch { return []; } };

// ---------------------------------------------------------------- text
// Drops links, local paths, emails and company hosts from any text that reaches the page.
export function sanitize(s: string): string;
export function sanitize(s: string | null): string | null;
export function sanitize(s: string | null | undefined): string | null | undefined;
export function sanitize(s: string | null | undefined): string | null | undefined {
  if (s == null) return s;
  return String(s)
    .replace(/\[([^\]]+)\]\([^)]*\)/g, '$1')
    .replace(/https?:\/\/\S+/g, '[enlace]')
    .replace(/[A-Za-z]:\\[^\s'"]*/g, '[ruta local]')
    .replace(/[\w.+-]+@[\w-]+\.[\w.]+/g, '[correo]')
    .replace(/\b[\w.-]+\.(atlassian\.net|amazonaws\.com|bitbucket\.org)\b/gi, '[host]');
}
// Some log lines were written by PowerShell in a legacy code page and read back as UTF-8 mojibake ("sesiÃ³n").
export function fixMojibake(s: string): string {
  if (!/Ã|Â/.test(s)) return s;
  try { const t = Buffer.from(s, 'latin1').toString('utf8'); return t.includes('�') ? s : t; } catch { return s; }
}

// ---------------------------------------------------------------- dates (local time)
const p2 = (n: number) => String(n).padStart(2, '0');
/** Local time with offset: 2026-12-07T09:45:00-06:00. */
export function iso(d: Date): string {
  const off = -d.getTimezoneOffset(); const sign = off >= 0 ? '+' : '-';
  return `${d.getFullYear()}-${p2(d.getMonth() + 1)}-${p2(d.getDate())}T${p2(d.getHours())}:${p2(d.getMinutes())}:${p2(d.getSeconds())}${sign}${p2(Math.floor(Math.abs(off) / 60))}:${p2(Math.abs(off) % 60)}`;
}
/** "20261205-131005" or "20261205131005" -> Date (local). */
export function parseStamp(s: string): Date | null {
  const m = /^(\d{4})(\d{2})(\d{2})-?(\d{2})(\d{2})(\d{2})$/.exec(s);
  return m ? new Date(+m[1], +m[2] - 1, +m[3], +m[4], +m[5], +m[6]) : null;
}

// ---------------------------------------------------------------- processes
export interface RunResult { ok: boolean; out: string; err: string }
/** Runs a fixed PowerShell command (never built from user input). */
export const runPs = (cmd: string, timeout = 30000): Promise<RunResult> => new Promise((resolve) => {
  execFile('powershell.exe', ['-NoProfile', '-NonInteractive', '-Command', cmd], { windowsHide: true, timeout }, (err, stdout, stderr) => {
    resolve({ ok: !err, out: String(stdout || ''), err: String(stderr || (err && err.message) || '') });
  });
});

// ---------------------------------------------------------------- HTTP
export type Req = IncomingMessage;
export type Res = ServerResponse;
export function send(res: Res, code: number, body: string | Buffer, type: string): void {
  res.writeHead(code, { 'Content-Type': type, 'Cache-Control': 'no-store', 'X-Content-Type-Options': 'nosniff' });
  res.end(body);
}
export const sendJson = (res: Res, obj: unknown): void => send(res, 200, JSON.stringify(obj), 'application/json; charset=utf-8');
/** JSON reply of the console, Mi día and library routes (no nosniff header, as before). */
export const json = (res: Res, code: number, obj: unknown): void => {
  res.writeHead(code, { 'Content-Type': 'application/json; charset=utf-8', 'Cache-Control': 'no-store' });
  res.end(JSON.stringify(obj));
};
