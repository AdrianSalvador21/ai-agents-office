// Imports Claude Code's own transcripts (~/.claude/projects/<folder>/<session>.jsonl) as clean sessions: your
// messages, Claude's answers and one-line tool labels. Never the tool inputs or outputs (that is 99% of the file
// and may hold secrets). The .jsonl format is internal to Claude Code and changes between versions, so every
// unknown line type is ignored and a file that cannot be read is skipped, never half-imported.
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import type { MessageRole, SessionInfo, SessionMode, SessionSource } from '@office/core';
import { keysIn, toolChip } from '@office/core';
import type { Store } from './store.ts';

/** Bump when the distill rules change: every transcript is read again once. */
const IMPORT_VERSION = 3;
const MAX_MESSAGES = 3000;
const MAX_TEXT = 20_000;

export interface Distilled {
  claudeSessionId: string;
  source: SessionSource;
  title: string;
  mode: SessionMode;
  key: string | null;
  branch: string | null;
  cwd: string | null;
  createdAt: string | null;
  updatedAt: string | null;
  messages: { role: MessageRole; text: string; ts: string }[];
}

/** Claude Code's own commands: they are not part of the conversation. */
const BUILTIN = /^\/(clear|compact|mcp|model|effort|config|status|cost|usage|login|logout|resume|continue|help|exit|quit|memory|permissions|hooks|agents|plugin|ide|theme|vim|fast|rewind|export|doctor|terminal-setup|context|todos|output-style|statusline|add-dir|bashes|release-notes|privacy-settings|upgrade|feedback|bug|review|init|artifacts|workflows)\b/;

/** Text a person typed, from a user line ('' for tool results and Claude Code's own injected lines). */
function userText(o: any): string {
  if (o.isMeta || o.isCompactSummary || o.isSidechain) return '';
  const c = o.message && o.message.content;
  const raw = typeof c === 'string' ? c : Array.isArray(c) ? c.filter((b: any) => b && b.type === 'text').map((b: any) => b.text).join('\n') : '';
  const t = String(raw || '').trim();
  // Slash commands arrive wrapped in tags; keep the command line, drop Claude Code's other bookkeeping.
  const cmd = /<command-name>([^<]+)<\/command-name>/.exec(t);
  if (cmd) {
    const name = cmd[1].trim();
    if (BUILTIN.test(name)) return '';
    const args = (/<command-args>([\s\S]*?)<\/command-args>/.exec(t) || [])[1] || '';
    return `${name}${args.trim() ? ' ' + args.trim() : ''}`;
  }
  if (/^<(local-command|system-reminder|command-message|task-notification|bash-|user-memory)/.test(t)) return '';
  return t;
}

export function modeOf(firstPrompt: string): SessionMode {
  if (/^\/stratis-spec(-impl)?\b/.test(firstPrompt)) return 'spec';
  if (/^\/stratis-(sprint|generate-task|triage|autoimpl)\b/.test(firstPrompt)) return 'ticket';
  return 'pregunta';
}

/** One transcript (its lines, already split) as a clean session. Returns null when nobody said anything. */
export function distill(lines: string[], claudeSessionId: string): Distilled | null {
  const out: Distilled = { claudeSessionId, source: 'terminal', title: '', mode: 'pregunta', key: null, branch: null, cwd: null, createdAt: null, updatedAt: null, messages: [] };
  let entry: string | null = null;
  const typed: string[] = [];
  const push = (role: MessageRole, text: string, ts: string) => {
    if (!text || out.messages.length >= MAX_MESSAGES) return;
    out.messages.push({ role, text: text.length > MAX_TEXT ? text.slice(0, MAX_TEXT) + '\n\n[recortado]' : text, ts });
  };
  for (const line of lines) {
    if (!line.trim()) continue;
    let o: any; try { o = JSON.parse(line); } catch { continue; }
    if (!o || typeof o !== 'object') continue;
    const ts = typeof o.timestamp === 'string' ? o.timestamp : out.updatedAt || '';
    if (o.type === 'ai-title' && typeof o.aiTitle === 'string') { out.title = o.aiTitle.trim(); continue; }
    if (o.type === 'ai-title' && typeof o.title === 'string') { out.title = o.title.trim(); continue; }
    if (o.type !== 'user' && o.type !== 'assistant') continue;
    if (o.entrypoint && !entry) entry = String(o.entrypoint);
    if (o.gitBranch && o.gitBranch !== 'HEAD') out.branch = o.gitBranch;
    if (o.cwd && !out.cwd) out.cwd = o.cwd;
    if (ts) { out.createdAt = out.createdAt || ts; out.updatedAt = ts; }
    if (o.type === 'user') {
      const t = userText(o);
      if (t) { typed.push(t); push('user', t, ts); }
    } else if (Array.isArray(o.message && o.message.content) && !o.isSidechain) {
      for (const b of o.message.content) {
        if (b.type === 'text' && b.text && b.text.trim()) push('assistant', b.text.trim(), ts);
        if (b.type === 'tool_use') { const c = toolChip(b.name, b.input); push('tool', c.target ? `${c.label} · ${c.target}` : c.label, ts); }
      }
    }
  }
  if (!typed.length) return null;
  out.source = entry === 'cli' ? 'terminal' : 'headless';
  out.mode = modeOf(typed[0]);
  // What you typed names the topic; the branch is only the folder's current branch (often unrelated), so last.
  const inRepo = !!out.cwd && /[\\/]repositories[\\/]/.test(out.cwd);
  out.key = keysIn(typed.join('\n'))[0] || (out.branch && inRepo ? keysIn(out.branch)[0] : null) || null;
  if (!out.title) out.title = typed[0].split('\n')[0].slice(0, 90);
  return out;
}

/** Project folders of Claude Code whose working directory is the workspace or one of its subfolders. */
export function projectDirs(workspace: string, claudeDir = path.join(os.homedir(), '.claude', 'projects')): string[] {
  const prefix = workspace.replace(/[^A-Za-z0-9]/g, '-');
  try {
    return fs.readdirSync(claudeDir, { withFileTypes: true })
      .filter((d) => d.isDirectory() && (d.name === prefix || d.name.startsWith(prefix + '-')))
      .map((d) => path.join(claudeDir, d.name));
  } catch { return []; }
}

const idFor = (claudeSessionId: string) => 'c-' + claudeSessionId.slice(0, 36);

/**
 * Reads every transcript that changed since the last import. Sessions started from the app are skipped (the app
 * already stores them as they happen). Returns how many sessions were (re)imported.
 */
export async function importSessions(store: Store, dirs: string[]): Promise<number> {
  let n = 0;
  for (const dir of dirs) {
    let files: fs.Dirent[] = [];
    try { files = fs.readdirSync(dir, { withFileTypes: true }); } catch { continue; }
    for (const f of files) {
      if (!f.isFile() || !f.name.endsWith('.jsonl')) continue;
      const file = path.join(dir, f.name);
      const markKey = `${file}#v${IMPORT_VERSION}`;
      let st: fs.Stats; try { st = fs.statSync(file); } catch { continue; }
      const mark = store.importMark(markKey);
      if (mark && mark.size === st.size && mark.mtimeMs === st.mtimeMs) continue;
      await new Promise((r) => setImmediate(r)); // one file per tick: the server keeps answering
      const claudeId = f.name.slice(0, -'.jsonl'.length);
      const owner = store.sessionByClaudeId(claudeId);
      if (owner && owner.source === 'app') continue;
      let text: string; try { text = fs.readFileSync(file, 'utf8'); } catch { continue; }
      const d = distill(text.split('\n'), claudeId);
      if (!d) continue;
      const now = new Date().toISOString();
      const s: SessionInfo = {
        id: idFor(claudeId), claudeSessionId: claudeId, mode: d.mode, source: d.source, title: d.title, key: d.key, branch: d.branch,
        cwd: d.cwd || '', status: 'idle', note: null, model: null, turns: 0, costUsd: 0, messages: d.messages.length,
        createdAt: d.createdAt || now, updatedAt: d.updatedAt || now,
        resumable: !!d.cwd && fs.existsSync(d.cwd),
      };
      store.replaceImported(s, d.messages, { file: markKey, size: st.size, mtimeMs: st.mtimeMs, sessionId: s.id });
      n++;
    }
  }
  return n;
}
