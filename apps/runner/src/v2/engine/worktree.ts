// The run's own copy of the repo: a git worktree on the ticket's branch, made from origin/<base>, with node_modules
// from a cache keyed by the lockfile (a junction, like the AutoImpl script). The person's checkouts are never touched.
import fs from 'node:fs';
import path from 'node:path';
import crypto from 'node:crypto';
import type { FlowBusiness } from '../../business.ts';
import { git, sh, type CmdResult } from './exec.ts';

export interface Worktree { dir: string; branch: string; base: string; repoDir: string; yarn: boolean }

export function slugify(text: string): string {
  const s = String(text || '').normalize('NFD').replace(/[̀-ͯ]/g, '').toLowerCase()
    .replace(/\[[^\]]*\]/g, ' ').replace(/[^a-z0-9]+/g, '-').replace(/^-+|-+$/g, '');
  return s.split('-').filter(Boolean).slice(0, 6).join('-') || 'cambio';
}
export const branchName = (key: string, title: string, type: string | null) =>
  `${/error|bug/i.test(type || '') ? 'fix' : 'feature'}/${key}-${slugify(title)}`;

export async function prepare(fb: FlowBusiness, slug: string, branch: string, dir: string, cacheRoot: string, log: (t: string) => void): Promise<Worktree> {
  const folder = fb.repos[slug];
  if (!folder) throw new Error(`repo desconocido: ${slug}`);
  const repoDir = path.join(fb.reposDir, folder);
  if (!fs.existsSync(path.join(repoDir, '.git'))) throw new Error(`no está clonado: repositories/${folder}`);
  const must = (r: CmdResult, what: string) => { if (r.code !== 0) throw new Error(`${what}: ${((r.err || '') + r.out).trim().split('\n').slice(-3).join(' ')}`); };
  const base = `origin/${fb.baseBranch}`;
  if (!fs.existsSync(path.join(dir, '.git'))) {
    log(`Preparando ${folder} desde ${base}`);
    must(await git(repoDir, ['fetch', 'origin', fb.baseBranch, '--quiet']), 'git fetch');
    const exists = (await git(repoDir, ['rev-parse', '--verify', '--quiet', `refs/heads/${branch}`])).code === 0;
    must(await git(repoDir, exists ? ['worktree', 'add', dir, branch] : ['worktree', 'add', '-b', branch, dir, base]), 'git worktree add');
  }
  const yarn = fb.yarn.includes(slug);
  const nm = path.join(dir, 'node_modules');
  if (!fs.existsSync(nm)) {
    const lock = ['package-lock.json', 'yarn.lock'].map((f) => path.join(dir, f)).find((f) => fs.existsSync(f)) || path.join(dir, 'package.json');
    const hash = crypto.createHash('sha256').update(fs.readFileSync(lock)).digest('hex').slice(0, 16);
    const cache = path.join(cacheRoot, folder, hash, 'node_modules');
    if (!fs.existsSync(cache)) {
      log('Instalando dependencias (una vez por versión del lockfile)');
      const cmd = yarn ? (lock.endsWith('yarn.lock') ? 'yarn install --frozen-lockfile --silent --non-interactive --network-timeout 600000' : 'yarn install --silent --non-interactive') : 'npm ci --silent --no-audit --no-fund';
      must(await sh(dir, cmd, { timeoutMs: 30 * 60_000 }), 'instalación de dependencias');
      fs.mkdirSync(path.dirname(cache), { recursive: true });
      fs.renameSync(nm, cache);
    }
    fs.symlinkSync(cache, nm, 'junction');
  }
  return { dir, branch, base, repoDir, yarn };
}

export function commands(wt: Worktree): { test: string; build: string | null; lint: string | null } {
  let pkg: { scripts?: Record<string, string> } = {};
  try { pkg = JSON.parse(fs.readFileSync(path.join(wt.dir, 'package.json'), 'utf8')); } catch { /* no package.json */ }
  const s = pkg.scripts || {};
  const run = (name: string) => (wt.yarn ? `yarn ${name}` : `npm run ${name}`);
  const test = /^ng test/.test(s.test || '') ? 'npx ng test --watch=false --browsers=ChromeHeadless'
    : wt.yarn ? 'yarn test --watchAll=false --passWithNoTests' : 'npm test -- --watchAll=false --passWithNoTests';
  return { test, build: s['build:qa'] ? run('build:qa') : s.build ? run('build') : null, lint: s.lint ? run('lint') : null };
}

/** Removes the worktree (the branch stays). */
export async function remove(wt: { repoDir: string; dir: string }): Promise<void> {
  const nm = path.join(wt.dir, 'node_modules');
  try { if (fs.lstatSync(nm).isSymbolicLink()) fs.unlinkSync(nm); } catch { /* not a junction */ }
  await git(wt.repoDir, ['worktree', 'remove', '--force', wt.dir]);
}
