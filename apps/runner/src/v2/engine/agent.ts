// One agent turn for a flow step: `claude -p` with the step's model, effort, tools and folders, awaited. Every
// stream line goes to `observe` (plan usage) and keeps the run's heartbeat alive; tool calls become ledger labels.
import { spawn } from 'node:child_process';
import type { Effort, ModelId } from '@office/core';
import { toolChip } from '@office/core';
import { kill } from './exec.ts';

export interface AgentRun {
  claudeBin: string;
  /** Arguments before Claude's own (tests launch a fake claude through node). */
  prefix?: string[];
  cwd: string;
  prompt: string;
  system: string;
  model: ModelId;
  effort: Effort;
  maxTurns: number;
  /** --allowedTools (with --permission-mode dontAsk, everything else is denied). */
  allowed: string[];
  disallowed?: string[];
  addDirs?: string[];
  /** --bare with ANTHROPIC_API_KEY instead of the person's plan. */
  apiKey?: boolean;
  /** Extra environment (STRATIS_OFFICE_AUTO marks automatic runs for the hooks). */
  env?: Record<string, string>;
  timeoutMs?: number;
  observe?(line: any): void;
  onTool?(label: string): void;
  onBeat?(): void;
  /** Abort signal of the run (cancel). */
  signal?: AbortSignal;
}
export interface AgentResult { ok: boolean; text: string; costUsd: number; turns: number; error: string | null; sessionId: string | null; cancelled: boolean }

export function runAgent(a: AgentRun): Promise<AgentResult> {
  return new Promise((resolve) => {
    const args = ['-p', a.prompt.startsWith('-') ? ' ' + a.prompt : a.prompt, '--output-format', 'stream-json', '--verbose',
      '--permission-mode', 'dontAsk', '--max-turns', String(a.maxTurns), '--model', a.model, '--effort', a.effort,
      '--append-system-prompt', a.system];
    if (a.apiKey) args.push('--bare');
    for (const d of a.addDirs || []) args.push('--add-dir', d);
    if (a.disallowed && a.disallowed.length) args.push('--disallowedTools', ...a.disallowed);
    args.push('--allowedTools', ...a.allowed);
    const res: AgentResult = { ok: false, text: '', costUsd: 0, turns: 0, error: null, sessionId: null, cancelled: false };
    if (a.apiKey && !process.env.ANTHROPIC_API_KEY) { resolve({ ...res, error: 'falta ANTHROPIC_API_KEY para correr con API key' }); return; }
    let child;
    try { child = spawn(a.claudeBin, [...(a.prefix || []), ...args], { cwd: a.cwd, env: { ...process.env, ...(a.env || {}) }, stdio: ['ignore', 'pipe', 'pipe'], windowsHide: true }); }
    catch { resolve({ ...res, error: 'no se pudo iniciar claude' }); return; }
    let buf = ''; let errTail = ''; let gotResult = false; let lastText = '';
    const timer = setTimeout(() => { res.error = 'tiempo agotado'; kill(child.pid); }, a.timeoutMs ?? 45 * 60_000);
    const onAbort = () => { res.cancelled = true; kill(child.pid); };
    a.signal?.addEventListener('abort', onAbort, { once: true });
    const line = (raw: string) => {
      let o: any; try { o = JSON.parse(raw); } catch { return; }
      a.onBeat?.();
      try { a.observe?.(o); } catch { /* usage is best effort */ }
      if (o.type === 'system' && o.subtype === 'init') res.sessionId = o.session_id || null;
      if (o.type === 'assistant' && o.message && Array.isArray(o.message.content) && !o.parent_tool_use_id) {
        for (const b of o.message.content) {
          if (b.type === 'text' && b.text) lastText = b.text;
          if (b.type === 'tool_use') { const c = toolChip(b.name, b.input); a.onTool?.(c.target ? `${c.label} · ${c.target}` : c.label); }
        }
      }
      if (o.type === 'result') {
        gotResult = true;
        res.turns = o.num_turns || 0; res.costUsd = o.total_cost_usd || 0;
        res.text = typeof o.result === 'string' ? o.result : lastText;
        res.ok = !o.is_error;
        if (o.is_error) res.error = o.subtype === 'error_max_turns' ? 'llegó al límite de pasos' : (typeof o.result === 'string' ? o.result.slice(0, 200) : 'terminó con error');
      }
    };
    child.stdout!.setEncoding('utf8');
    child.stdout!.on('data', (c: string) => { buf += c; let i; while ((i = buf.indexOf('\n')) >= 0) { const l = buf.slice(0, i).trim(); buf = buf.slice(i + 1); if (l) line(l); } });
    child.stderr!.setEncoding('utf8');
    child.stderr!.on('data', (c: string) => { errTail = (errTail + c).slice(-600); });
    const finish = () => {
      clearTimeout(timer); a.signal?.removeEventListener('abort', onAbort);
      if (buf.trim()) line(buf.trim());
      if (!gotResult && !res.error && !res.cancelled) res.error = /login|auth|401/i.test(errTail) ? 'la sesión de Claude expiró' : 'claude terminó sin resultado';
      resolve(res);
    };
    child.on('error', () => { res.error = 'no se pudo iniciar claude'; finish(); });
    child.on('close', finish);
  });
}
