// Adrian's Office — Claude Code hook: appends one sanitized line per event to
// %LOCALAPPDATA%\stratis-office\events.jsonl so the office can show what each session and agent is doing.
// Stores only the event name, the skill / agent / tool name, a short session id, the time and the ticket keys
// (SED / SSM / SSU) a prompt, a skill argument or the checked-out branch names — Mi día uses them to know what
// you worked on. Never stores prompt text, tool inputs or outputs. Never writes to stdout, never fails: a hook must
// not block a session.
// Runs with plain `node hooks/office-event.ts` (Node strips the types): erasable syntax and node: imports only.
import fs from 'node:fs';
import path from 'node:path';
import os from 'node:os';

const MAX_BYTES = 5 * 1024 * 1024;

/** The only fields ever written. */
interface OfficeLine {
  ts: string; event: string; session: string; tool?: string; skill?: string; keys?: string[]; agent?: string; agentId?: string;
  command?: string; source?: string; reason?: string; dir?: string; branchKeys?: string[]; entry?: string; auto?: string;
}
/** The hook payload fields this script reads (Claude Code sends more; they are ignored). */
interface HookInput {
  hook_event_name?: string; session_id?: string; tool_name?: string; tool_input?: { skill?: unknown; args?: unknown; subagent_type?: unknown };
  agent_type?: string; agent_id?: string; prompt?: string; source?: string; reason?: string; cwd?: string;
}

const keysIn = (s: unknown): string[] => [...new Set([...String(s || '').matchAll(/\b(SED|SSM|SSU)-(\d{1,6})\b/gi)].map((m) => `${m[1].toUpperCase()}-${m[2]}`))].slice(0, 5);
// Ticket key of the branch checked out in cwd (reads .git/HEAD; worktrees and detached HEADs give nothing).
function branchKeys(cwd: string): string[] {
  try { return keysIn(/ref: refs\/heads\/(\S+)/.exec(fs.readFileSync(path.join(cwd, '.git', 'HEAD'), 'utf8'))![1]); } catch { return []; }
}

function main(raw: string): void {
  let h: HookInput;
  try { h = JSON.parse(raw || '{}'); } catch { return; }
  const ev = h.hook_event_name;
  if (!ev) return;
  const out: OfficeLine = { ts: new Date().toISOString(), event: ev, session: String(h.session_id || '').slice(0, 8) };
  const ti = h.tool_input || {};
  if (h.tool_name) out.tool = h.tool_name;
  if (h.tool_name === 'Skill' && typeof ti.skill === 'string') {
    out.skill = ti.skill.split(/\s/)[0].slice(0, 80);
    const k = keysIn(`${ti.skill} ${ti.args || ''}`); if (k.length) out.keys = k;
  }
  if (h.tool_name === 'Agent') out.agent = String(ti.subagent_type || 'general-purpose').slice(0, 80);
  if (h.agent_type) out.agent = String(h.agent_type).slice(0, 80);
  if (h.agent_id) out.agentId = String(h.agent_id).slice(0, 12);
  if (ev === 'UserPromptSubmit') {
    // Only a leading slash command name and the ticket keys it mentions; the prompt text itself is never stored.
    const prompt = String(h.prompt || '');
    const m = /^\s*\/([\w:-]{1,60})/.exec(prompt);
    if (m) out.command = m[1];
    const k = keysIn(prompt); if (k.length) out.keys = k;
  }
  if (ev === 'SessionStart' && h.source) out.source = String(h.source).slice(0, 20);
  if (ev === 'SessionEnd' && h.reason) out.reason = String(h.reason).slice(0, 30);
  if (h.cwd) {
    out.dir = path.basename(String(h.cwd)).slice(0, 80);
    if (ev === 'UserPromptSubmit' || ev === 'SessionStart') { const b = branchKeys(String(h.cwd)); if (b.length) out.branchKeys = b; }
  }
  if (process.env.CLAUDE_CODE_ENTRYPOINT) out.entry = String(process.env.CLAUDE_CODE_ENTRYPOINT).slice(0, 20);
  // Mi día's own automatic runs (Karen's meeting prep) set this; they are not the user's work.
  if (process.env.STRATIS_OFFICE_AUTO) out.auto = String(process.env.STRATIS_OFFICE_AUTO).slice(0, 20);

  const base = process.env.LOCALAPPDATA || path.join(os.homedir(), '.local', 'share');
  const dir = path.join(base, 'stratis-office');
  const file = path.join(dir, 'events.jsonl');
  fs.mkdirSync(dir, { recursive: true });
  try { if (fs.statSync(file).size > MAX_BYTES) fs.renameSync(file, file + '.1'); } catch { /* no file yet */ }
  fs.appendFileSync(file, JSON.stringify(out) + '\n', 'utf8');
}

let buf = '';
process.stdin.setEncoding('utf8');
process.stdin.on('data', (c: string) => { buf += c; if (buf.length > 1_000_000) buf = buf.slice(0, 1_000_000); });
process.stdin.on('end', () => { try { main(buf); } catch { /* never fail */ } process.exit(0); });
setTimeout(() => process.exit(0), 3000).unref();
