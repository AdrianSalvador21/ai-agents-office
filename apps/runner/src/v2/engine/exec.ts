// Commands the engine runs itself (git, tests, builds, criteria): no credentials in their environment, a timeout,
// output captured (and optionally saved as evidence). Never built from model output without the allowlist.
import fs from 'node:fs';
import path from 'node:path';
import { spawn, execFile } from 'node:child_process';

/** Git's sh (CRA's build:qa scripts run `sh -ac`). */
const GIT_SH = 'C:\\Program Files\\Git\\usr\\bin';
const SECRET_ENV = /token|secret|password|passwd|apikey|api_key|aws_|anthropic|github|npm_config__auth|jira/i;
const MAX_OUT = 2_000_000;

export function cleanEnv(extra: Record<string, string> = {}): NodeJS.ProcessEnv {
  const env: NodeJS.ProcessEnv = {};
  for (const [k, v] of Object.entries(process.env)) if (!SECRET_ENV.test(k)) env[k] = v;
  if (process.platform === 'win32' && fs.existsSync(GIT_SH)) env.PATH = `${GIT_SH};${env.PATH || env.Path || ''}`;
  return { ...env, ...extra };
}

export interface CmdResult { code: number; out: string; timedOut: boolean; /** git only: stderr apart, so warnings never mix with what a command lists. */ err?: string }

/** Runs a shell command line in `cwd`. `outFile` keeps the full output as evidence. */
export function sh(cwd: string, command: string, o: { env?: Record<string, string>; timeoutMs?: number; outFile?: string } = {}): Promise<CmdResult> {
  return new Promise((resolve) => {
    let out = ''; let timedOut = false;
    const child = spawn(command, { cwd, shell: true, env: cleanEnv(o.env), windowsHide: true });
    const add = (c: Buffer) => { if (out.length < MAX_OUT) out += c.toString('utf8'); };
    child.stdout.on('data', add); child.stderr.on('data', add);
    const timer = setTimeout(() => { timedOut = true; kill(child.pid); }, o.timeoutMs ?? 15 * 60_000);
    const done = (code: number) => {
      clearTimeout(timer);
      if (o.outFile) { try { fs.mkdirSync(path.dirname(o.outFile), { recursive: true }); fs.writeFileSync(o.outFile, out); } catch { /* evidence is best effort */ } }
      resolve({ code, out, timedOut });
    };
    child.on('error', () => done(127));
    child.on('close', (code) => done(code ?? 1));
  });
}

export function kill(pid: number | undefined): void {
  if (!pid) return;
  if (process.platform === 'win32') execFile('taskkill', ['/PID', String(pid), '/T', '/F'], { windowsHide: true }, () => {});
  else { try { process.kill(pid, 'SIGTERM'); } catch { /* gone */ } }
}

/** git with fixed arguments (never a shell string). `out` is stdout only; `err` keeps stderr (warnings, errors). */
export function git(cwd: string, args: string[], timeoutMs = 5 * 60_000): Promise<CmdResult> {
  return new Promise((resolve) => {
    execFile('git', ['-c', 'core.longpaths=true', ...args], { cwd, env: cleanEnv(), windowsHide: true, timeout: timeoutMs, maxBuffer: 64 * 1024 * 1024 }, (err, stdout, stderr) => {
      resolve({ code: err ? (typeof (err as { code?: unknown }).code === 'number' ? (err as { code: number }).code : 1) : 0, out: String(stdout || ''), err: String(stderr || ''), timedOut: !!(err && (err as { killed?: boolean }).killed) });
    });
  });
}

/** Last useful lines of a long output (for a ledger entry or a failure signature). */
export function tail(out: string, lines = 40): string {
  return out.replace(/\r/g, '').split('\n').filter((l) => l.trim()).slice(-lines).join('\n');
}

/** Failing lines of a test run, with a little context (what the repair agent needs, nothing else). */
export function testFailures(out: string, max = 300): string {
  const lines = out.replace(/\r/g, '').split('\n'); const keep: string[] = [];
  for (let i = 0; i < lines.length && keep.length < max; i++) {
    if (/^\s*(FAIL\s|●\s(?!Console)|FAILED|Error:|Expected|Received|TOTAL:|Tests:|Test Suites:|ERROR in|Failed to compile)/.test(lines[i])) keep.push(...lines.slice(i, i + 7));
  }
  return (keep.length ? keep : lines.slice(-80)).join('\n');
}

/** Criterion commands the engine may run: package scripts and node, never anything else. */
export function allowedCriterionCommand(cmd: string): string | null {
  const c = cmd.trim().replace(/^CI=true\s+/, '');
  if (/[;&|`$<>\r\n]/.test(c)) return null; // no chaining, pipes, redirection or substitution
  return /^(npm (test|run [\w:-]+)|npx (jest|ng|react-scripts)|yarn (test|[\w:-]+)|node [\w./-]+\.(m?js|cjs))\b/.test(c) ? c : null;
}

/** "//c/Users/…" form of an absolute path, the one Claude Code's Edit() rules match on Windows (F0). */
export function ruleFor(absDir: string): string {
  const p = path.resolve(absDir).replace(/\\/g, '/').replace(/^([A-Za-z]):/, (_m, d: string) => d.toLowerCase());
  return `Edit(//${p.replace(/^\/+/, '')}/**)`;
}
