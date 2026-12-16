// Plan usage, read from Claude Code's stream-json `rate_limit_event` (utilization of the 5-hour and 7-day windows).
// Every console conversation and run feeds it; `probe()` asks for a fresh reading with the cheapest possible run
// (haiku, no tools, no MCP, no session file).
import { spawn } from 'node:child_process';
import type { UsageSnapshot, UsageWindow } from '@office/core';

const win = (w: any): UsageWindow | null => {
  if (!w || typeof w.utilization !== 'number') return null;
  return { pct: Math.max(0, Math.min(1, w.utilization)), resetsAt: typeof w.resetsAt === 'number' ? new Date(w.resetsAt * 1000).toISOString() : null };
};

/** UsageSnapshot from one stream-json line, or null when the line is not a rate_limit_event. */
export function usageFromLine(o: any, source: string, now = new Date()): UsageSnapshot | null {
  if (!o || o.type !== 'rate_limit_event' || !o.rate_limit_info) return null;
  const info = o.rate_limit_info;
  const w = info.unifiedWindows || {};
  return { ts: now.toISOString(), status: String(info.status || 'unknown'), fiveHour: win(w.five_hour), sevenDay: win(w.seven_day), source };
}

/** Whether a long run should wait: the 5-hour window is above `threshold` (0–1), or Claude refused already. */
export function shouldWait(u: UsageSnapshot | null, threshold = 0.8): string | null {
  if (!u) return null;
  if (u.status !== 'allowed' && u.status !== 'unknown') return 'Claude rechazó la corrida por el límite del plan';
  if (u.fiveHour && u.fiveHour.pct >= threshold) return `la ventana de 5 h va en ${Math.round(u.fiveHour.pct * 100)}%`;
  return null;
}

/**
 * One cheap headless run whose only purpose is the rate_limit_event (haiku, no tools, no MCP, no session file).
 * Every parsed line goes to `observe`; resolves true when the process ran.
 */
export function probe(claudeBin: string, cwd: string, observe: (line: any) => void): Promise<boolean> {
  return new Promise((resolve) => {
    const args = ['-p', '.', '--model', 'haiku', '--effort', 'low', '--max-turns', '1', '--output-format', 'stream-json', '--verbose',
      '--tools', '', '--strict-mcp-config', '--no-session-persistence'];
    let child;
    try {
      child = spawn(claudeBin, args, { cwd, env: { ...process.env, STRATIS_OFFICE_AUTO: 'usage-probe' }, stdio: ['ignore', 'pipe', 'ignore'], windowsHide: true });
    } catch { resolve(false); return; }
    let buf = '';
    const timer = setTimeout(() => { try { child.kill(); } catch { /* gone */ } }, 60_000);
    const feed = (line: string) => { if (!line) return; try { observe(JSON.parse(line)); } catch { /* not JSON */ } };
    child.stdout!.setEncoding('utf8');
    child.stdout!.on('data', (c: string) => {
      buf += c; let i;
      while ((i = buf.indexOf('\n')) >= 0) { feed(buf.slice(0, i).trim()); buf = buf.slice(i + 1); }
    });
    child.on('error', () => { clearTimeout(timer); resolve(false); });
    child.on('close', () => { clearTimeout(timer); feed(buf.trim()); resolve(true); });
  });
}
