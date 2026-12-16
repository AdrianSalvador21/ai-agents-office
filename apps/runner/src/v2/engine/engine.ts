// The flow engine: runs a ticket through its route (enrich → plan/critic → implement → integrator → code review →
// QA → release), one `claude -p` per agent step with the step's model and effort, and the engine itself running
// git, tests, builds and criteria. Every step leaves files in the run folder and a ledger entry; the state machine
// (../flow.ts) decides what comes next, including going back when a criterion, a finding or QA fails.
// Nothing leaves the machine on its own: the branch is pushed only when a person asks.
import fs from 'node:fs';
import path from 'node:path';
import crypto from 'node:crypto';
import type {
  BackReason, Criterion, CriterionResult, Finding, FlowConfig, Pending, RouteId, Run, RunArtifacts, RunEvent, StepConfig, StepId, Subtask,
} from '@office/core';
import { ROUTES } from '@office/core';
import type { FlowBusiness } from '../../business.ts';
import { json, type Req, type Res } from '../../util.ts';
import type { Store } from '../store.ts';
import { createRun, transition } from '../flow.ts';
import { shouldWait } from '../usage.ts';
import { runAgent, type AgentResult } from './agent.ts';
import { allowedCriterionCommand, git, ruleFor, sh, tail, testFailures } from './exec.ts';
import { addedLines, checkChange } from './gate.ts';
import { blocking, correctionFrom, criticPrompt, enrichPrompt, implementPrompt, planPrompt, releasePrompt, repairPrompt, reviewPrompt, type StepContext } from './prompts.ts';
import { branchName, commands, prepare, remove, type Worktree } from './worktree.ts';
import { inHours, loadConfig, saveConfig } from './config.ts';

const READ = ['Read', 'Grep', 'Glob'];
const JIRA_READ = ['mcp__atlassian__getJiraIssue', 'mcp__atlassian__searchJiraIssuesUsingJql', 'mcp__atlassian__getConfluenceContent', 'mcp__atlassian__searchConfluence', 'mcp__atlassian__search'];
const NEVER = ['Bash(git push*)', 'Bash(git merge*)', 'Bash(git reset*)', 'Bash(rm *)', 'Read(**/.env*)', 'WebFetch'];
const SYSTEM = 'Trabajas dentro de Agent Office, una corrida automática por pasos. Nadie te lee en vivo: si algo bloquea, déjalo como pregunta en el JSON de salida que se te pide. Escribe siempre ese JSON al terminar.';
const MAX_REPAIRS = 2;
const MAX_ACTIVE = 2;

export interface EngineOptions {
  store: Store;
  fb: FlowBusiness;
  claudeBin: string | null;
  /** Workspace root: enrich, plan and critic run here (skills, rules, MCP). */
  workspace: string;
  stateDir: string;
  machine: string;
  observe(line: any): void;
  authorized(req: Req): boolean;
  readBody(req: Req): Promise<any>;
  /** Arguments before Claude's own (tests only). */
  claudePrefix?: string[];
  /** Automation polling interval; 0 turns the timer off (tests). */
  tickEveryMs?: number;
}

type Out = Record<string, any>;
const now = () => new Date().toISOString();
const hhmm = () => { const d = new Date(); return `${d.getHours()}:${String(d.getMinutes()).padStart(2, '0')}`; };

export function createEngine(o: EngineOptions) {
  const { store, fb } = o;
  const runsRoot = path.join(o.stateDir, 'runs');
  const cacheRoot = path.join(o.stateDir, 'nm-cache');
  const configFile = path.join(o.stateDir, 'flow-config.json');
  let config: FlowConfig = loadConfig(configFile);
  const active = new Map<string, AbortController>();
  fs.mkdirSync(runsRoot, { recursive: true });

  // ---------------------------------------------------------------- files of a run
  const dirOf = (id: string) => path.join(runsRoot, id);
  const file = (id: string, name: string) => path.join(dirOf(id), name);
  const readJson = <T>(p: string, fallback: T): T => { try { return JSON.parse(fs.readFileSync(p, 'utf8')) as T; } catch { return fallback; } };
  const writeJson = (p: string, v: unknown) => { fs.mkdirSync(path.dirname(p), { recursive: true }); fs.writeFileSync(p, JSON.stringify(v, null, 2)); };
  const readText = (p: string) => { try { return fs.readFileSync(p, 'utf8'); } catch { return null; } };
  const outOf = (id: string, name: string): Out | null => readJson<Out | null>(file(id, `out/${name}.json`), null);
  const clearOut = (id: string, name: string) => { try { fs.unlinkSync(file(id, `out/${name}.json`)); } catch { /* not there */ } };
  const takeFeedback = (id: string): string | null => {
    const p = file(id, 'feedback.txt'); const t = readText(p);
    if (t != null) { try { fs.unlinkSync(p); } catch { /* gone */ } }
    return t && t.trim() ? t.trim() : null;
  };

  function ledger(run: Run, step: string | null, text: string): void {
    store.log(run.id, 'ledger', { step, text }, now());
    try { fs.appendFileSync(file(run.id, 'ledger.md'), `- ${hhmm()} · ${step || 'corrida'} · ${text.replace(/\n/g, ' ')}\n`); } catch { /* folder gone */ }
  }
  function apply(run: Run, ev: RunEvent): Run {
    const t = transition(run, ev, now());
    if (!t.ok) { ledger(run, run.step, `(sin cambio: ${t.error})`); return run; }
    store.saveRun(t.run);
    return t.run;
  }
  const patch = (run: Run, p: Partial<Run>): Run => { const r = { ...run, ...p, updatedAt: now() }; store.saveRun(r); return r; };
  const cfg = (run: Run, step: StepId): StepConfig => config.routes[run.route][step] || { model: 'sonnet', effort: 'medium', maxTurns: 60 };
  const ctx = (run: Run, feedback: string | null): StepContext => ({ key: run.key, parentKey: run.parentKey, runDir: dirOf(run.id), repos: fb.repos, investigator: fb.investigator, feedback });

  async function agent(run: Run, step: StepId, prompt: string, a: { cwd: string; allowed: string[]; addDirs?: string[] }, signal: AbortSignal): Promise<AgentResult> {
    if (!o.claudeBin) throw new Error('no se encontró el CLI de claude en esta máquina');
    const c = cfg(run, step);
    let lastBeat = 0;
    const r = await runAgent({
      claudeBin: o.claudeBin, prefix: o.claudePrefix, cwd: a.cwd, prompt, system: SYSTEM, model: c.model, effort: c.effort, maxTurns: c.maxTurns,
      allowed: a.allowed, disallowed: NEVER, addDirs: a.addDirs, apiKey: run.automatic && config.automation.useApiKey,
      env: run.automatic ? { STRATIS_OFFICE_AUTO: 'flow' } : {}, observe: o.observe, signal,
      onTool: (label) => store.log(run.id, 'tool', { step, label }, now()),
      onBeat: () => { if (Date.now() - lastBeat > 20_000) { lastBeat = Date.now(); const cur = store.getRun(run.id); if (cur && cur.state === 'running') store.saveRun({ ...cur, heartbeatAt: now() }); } },
    });
    store.log(run.id, 'agent', { step, model: c.model, effort: c.effort, turns: r.turns, costUsd: r.costUsd, ok: r.ok, error: r.error }, now());
    if (r.cancelled) throw new Error('cancelada');
    if (!r.ok && r.error && !/límite de pasos/.test(r.error)) throw new Error(`${step}: ${r.error}`);
    return r;
  }

  // ---------------------------------------------------------------- worktree of a run
  async function worktree(run: Run): Promise<Worktree> {
    if (!run.repo) throw new Error('la corrida no tiene repo');
    const t = readJson<Out>(file(run.id, 'ticket.json'), {});
    const branch = run.branch || branchName(run.parentKey || run.key, String(t.summary || run.title), (t.type as string) || null);
    const wt = await prepare(fb, run.repo, branch, file(run.id, 'wt'), cacheRoot, (msg) => ledger(run, 'implement', msg));
    if (run.branch !== branch) patch(store.getRun(run.id)!, { branch });
    return wt;
  }
  async function changed(wt: Worktree): Promise<{ files: string[]; diff: string }> {
    await git(wt.dir, ['add', '-A', '-N']);
    const files = (await git(wt.dir, ['diff', '--name-only', 'HEAD'])).out.split('\n').map((s) => s.trim()).filter(Boolean);
    const diff = (await git(wt.dir, ['diff', 'HEAD', '--unified=0'])).out;
    return { files, diff };
  }
  async function gateProblems(wt: Worktree): Promise<{ problems: string[]; files: string[] }> {
    const { files, diff } = await changed(wt);
    const hosts = new Map<string, boolean>();
    for (const l of addedLines(diff)) for (const m of l.matchAll(/https?:\/\/([^\s/'"`)]+)/g)) hosts.set(m[1], (await git(wt.dir, ['grep', '-q', '-F', '-e', m[1], 'HEAD', '--', 'src'])).code === 0);
    return { problems: checkChange(fb, files, addedLines(diff), (h) => hosts.get(h) ?? false), files };
  }
  async function commit(run: Run, wt: Worktree, message: string): Promise<boolean> {
    await git(wt.dir, ['add', '-A']);
    if ((await git(wt.dir, ['diff', '--cached', '--quiet'])).code === 0) return false;
    const r = await git(wt.dir, ['commit', '-q', '-m', message]);
    if (r.code !== 0) throw new Error('git commit: ' + tail((r.err || '') + r.out, 3));
    return true;
  }
  const subtasks = (id: string) => readJson<Subtask[]>(file(id, 'subtareas.json'), []).map((s, i) => ({ ...s, id: String(s.id || i + 1), files: s.files || [], status: s.status || 'pendiente', kind: s.kind || 'plan' }) as Subtask);
  const commitType = (run: Run) => (run.branch && run.branch.startsWith('fix/') ? 'fix' : 'feat');

  // ---------------------------------------------------------------- steps
  type StepOut = RunEvent | null; // null: the step already moved the run itself

  async function execStep(run: Run, signal: AbortSignal): Promise<StepOut> {
    const step = run.step!;
    const fbText = takeFeedback(run.id);
    const c = ctx(run, fbText);
    const runDir = dirOf(run.id);
    const inRun = ruleFor(runDir);
    ledger(run, step, `Empieza (vuelta ${run.iteration})${fbText ? ' con tu indicación' : ''}`);

    if (step === 'enrich' || step === 'plan' || step === 'critico') {
      clearOut(run.id, step);
      const prompt = step === 'enrich' ? enrichPrompt(c) : step === 'plan' ? planPrompt(c) : criticPrompt(c);
      const allowed = [...READ, ...JIRA_READ, inRun, ...(step === 'enrich' && fb.investigator ? ['Agent'] : [])];
      await agent(run, step, prompt, { cwd: o.workspace, allowed, addDirs: [runDir] }, signal);
      const out = outOf(run.id, step);
      if (!out) throw new Error(`${step} no dejó su resultado (out/${step}.json)`);
      if (out.status === 'needs_input') {
        const options = Array.isArray(out.options) ? out.options.map((x: unknown) => String(x).slice(0, 300)).filter(Boolean).slice(0, 6) : [];
        return { type: 'needInput', reason: `Duda en ${step}`, pending: { kind: 'question', step, question: String(out.question || 'Hay una duda que bloquea el paso'), options } };
      }

      if (step === 'enrich') {
        const t = readJson<Out>(file(run.id, 'ticket.json'), {});
        const repo = typeof t.repo === 'string' && fb.repos[t.repo] ? t.repo : null;
        let cur = patch(store.getRun(run.id)!, { repo, title: String(t.summary || run.title).slice(0, 140), parentKey: (t.parentKey as string) || run.parentKey });
        ledger(cur, step, `Repo: ${repo || 'ninguno'} · ruta sugerida: ${t.route || '—'}`);
        if (!repo) return { type: 'needInput', reason: 'El ticket no toca ninguno de los frontends que el flujo sabe trabajar', pending: { kind: 'stop', why: 'sin repo de frontend' } };
        if (cur.routeChoice === 'auto' && t.route === 'rapida' && cur.route !== 'rapida') {
          cur = patch(cur, { route: 'rapida', steps: [...ROUTES.rapida] });
          ledger(cur, step, 'Ruta rápida (la propuso enrich)');
        }
        return { type: 'stepDone' };
      }
      if (step === 'critico' && out.status === 'to_completa') {
        const cur = patch(store.getRun(run.id)!, { route: 'completa', steps: [...ROUTES.completa], step: 'plan' });
        ledger(cur, step, `Pasa a la ruta completa: ${out.reason || 'no cabe en la rápida'}`);
        return null;
      }
      const subs = subtasks(run.id); const crit = readJson<Criterion[]>(file(run.id, 'criterios.json'), []);
      ledger(run, step, `Plan: ${subs.length} subtareas, ${crit.length} criterios`);
      if (!subs.length) throw new Error('el plan no tiene subtareas');
      if (step === 'plan' && (!run.automatic || out.scopeChange)) {
        return { type: 'needInput', reason: out.scopeChange ? 'El plan cambia el alcance: revísalo' : 'Revisa y aprueba el plan', pending: { kind: 'plan' } };
      }
      return { type: 'stepDone' };
    }

    if (step === 'implement') {
      const wt = await worktree(run);
      const all = subtasks(run.id);
      for (const s of all.filter((x) => x.status !== 'hecha')) {
        if (signal.aborted) return null;
        clearOut(run.id, `implement-${s.id}`);
        await agent(run, step, implementPrompt(c, s, all.filter((x) => x.status === 'hecha')), { cwd: wt.dir, allowed: [...READ, 'Edit(src/**)', ruleFor(path.join(runDir, 'out'))], addDirs: [runDir] }, signal);
        const out = outOf(run.id, `implement-${s.id}`) || { status: 'ok', summary: '' };
        const gate = await gateProblems(wt);
        if (gate.problems.length) {
          await git(wt.dir, ['reset', '-q', '--hard', 'HEAD']); await git(wt.dir, ['clean', '-q', '-fd']);
          s.status = 'bloqueada'; s.reason = 'compuerta: ' + gate.problems.join('; ');
          writeJson(file(run.id, 'subtareas.json'), all);
          ledger(run, step, `Subtarea ${s.id} descartada por la compuerta de seguridad: ${gate.problems.join('; ')}`);
          return { type: 'needInput', reason: `La subtarea ${s.id} tocó algo prohibido`, pending: { kind: 'question', step, question: `La compuerta descartó la subtarea ${s.id} (${gate.problems.join('; ')}). ¿Cómo sigo?` } };
        }
        if (out.status === 'blocked') {
          s.status = 'bloqueada'; s.reason = String(out.reason || '');
          writeJson(file(run.id, 'subtareas.json'), all);
          ledger(run, step, `Subtarea ${s.id} bloqueada: ${s.reason}`);
          return { type: 'needInput', reason: `Subtarea ${s.id} bloqueada`, pending: { kind: 'question', step, question: `Subtarea ${s.id} (${s.title}) bloqueada: ${s.reason}` } };
        }
        const did = await commit(run, wt, `${commitType(run)}(${run.parentKey || run.key}): ${s.title.slice(0, 72)}`);
        s.status = 'hecha'; writeJson(file(run.id, 'subtareas.json'), all);
        ledger(run, step, `Subtarea ${s.id} hecha${did ? '' : ' (sin cambios)'}: ${out.summary || s.title}`);
      }
      return { type: 'stepDone' };
    }

    if (step === 'integrador') {
      const wt = await worktree(run);
      const cmds = commands(wt);
      const checks: { what: 'tests' | 'build' | 'lint'; cmd: string; env: Record<string, string> }[] = [
        { what: 'tests', cmd: cmds.test, env: { CI: 'true' } },
        ...(cmds.lint ? [{ what: 'lint' as const, cmd: cmds.lint, env: {} }] : []),
        ...(cmds.build ? [{ what: 'build' as const, cmd: cmds.build, env: {} }] : []),
      ];
      let repairs = 0;
      for (const ch of checks) {
        for (;;) {
          if (signal.aborted) return null;
          const r = await sh(wt.dir, ch.cmd, { env: ch.env, outFile: file(run.id, `evidencia/${ch.what}.txt`), timeoutMs: 30 * 60_000 });
          if (r.code === 0) { ledger(run, step, `${ch.what}: ok`); break; }
          if (repairs >= MAX_REPAIRS) {
            ledger(run, step, `${ch.what} sigue fallando después de ${MAX_REPAIRS} reparaciones`);
            return { type: 'needInput', reason: `${ch.what} sigue fallando después de ${MAX_REPAIRS} reparaciones`, pending: { kind: 'stop', why: tail(testFailures(r.out), 12) } };
          }
          repairs++;
          ledger(run, step, `${ch.what} falló; reparación ${repairs} de ${MAX_REPAIRS}`);
          clearOut(run.id, 'integrador');
          await agent(run, step, repairPrompt(c, testFailures(r.out), ch.what), { cwd: wt.dir, allowed: [...READ, 'Edit(src/**)', ruleFor(path.join(runDir, 'out'))], addDirs: [runDir] }, signal);
          const gate = await gateProblems(wt);
          if (gate.problems.length) { await git(wt.dir, ['reset', '-q', '--hard', 'HEAD']); await git(wt.dir, ['clean', '-q', '-fd']); ledger(run, step, 'La reparación tocó algo prohibido; se descartó'); continue; }
          await commit(run, wt, `${commitType(run)}(${run.parentKey || run.key}): fix ${ch.what}`);
        }
      }
      return { type: 'stepDone' };
    }

    if (step === 'code-review') {
      const wt = await worktree(run);
      const diff = (await git(wt.dir, ['diff', `${wt.base}...HEAD`])).out;
      fs.writeFileSync(file(run.id, 'diff.patch'), diff);
      if (!diff.trim()) { ledger(run, step, 'No hay diff que revisar'); return { type: 'stepDone' }; }
      const reviewers = ['seguridad', 'calidad'] as const;
      for (const r of reviewers) clearOut(run.id, `review-${r}`);
      await Promise.all(reviewers.map((r) => agent(run, step, reviewPrompt(c, r), { cwd: wt.dir, allowed: [...READ, ruleFor(path.join(runDir, 'out'))], addDirs: [runDir] }, signal)));
      let n = 0;
      const findings: Finding[] = reviewers.flatMap((r) => ((outOf(run.id, `review-${r}`) || {}).findings || []).slice(0, 5).map((x: Out) => ({
        id: `F-${++n}`, reviewer: r, severity: (['alta', 'media', 'baja'].includes(x.severity) ? x.severity : 'baja') as Finding['severity'],
        file: String(x.file || ''), line: Number.isInteger(x.line) ? x.line : null, title: String(x.title || '').slice(0, 160), detail: String(x.detail || '').slice(0, 1200),
      })));
      writeJson(file(run.id, 'findings.json'), findings);
      const block = blocking(findings);
      ledger(run, step, `${findings.length} hallazgos (${block.length} altos o medios)`);
      if (!block.length) return { type: 'stepDone' };
      if (!run.automatic) return { type: 'needInput', reason: `La revisión dejó ${block.length} hallazgos altos o medios`, pending: { kind: 'findings', findings: block } };
      return sendBack(run, block.map((f) => correctionFrom(`R${run.iteration}-${f.id}`, f)), { kind: 'finding', ref: block.map((f) => f.title).sort().join(' | ').slice(0, 200), detail: block.map((f) => f.title).join('; ') });
    }

    if (step === 'qa') {
      const wt = await worktree(run);
      const crit = readJson<Criterion[]>(file(run.id, 'criterios.json'), []);
      const manual = readJson<Record<string, 'pasa' | 'falla'>>(file(run.id, 'qa-manual.json'), {});
      const results: CriterionResult[] = [];
      for (const k of crit) {
        if (signal.aborted) return null;
        const cmd = k.comando ? allowedCriterionCommand(k.comando) : null;
        if ((k.tipo === 'test' || k.tipo === 'comando' || k.tipo === 'api') && cmd) {
          const ev = `evidencia/${k.id}.txt`;
          const r = await sh(wt.dir, cmd, { env: { CI: 'true' }, outFile: file(run.id, ev), timeoutMs: 15 * 60_000 });
          results.push({ id: k.id, status: r.code === 0 ? 'pasa' : 'falla', exit: r.code, output: tail(r.out, 15), ts: now(), evidence: ev });
        } else if (manual[k.id]) {
          results.push({ id: k.id, status: manual[k.id], exit: null, output: 'verificado por una persona', ts: now() });
        } else {
          results.push({ id: k.id, status: 'pendiente', exit: null, output: k.comando && !cmd ? 'comando fuera de la lista permitida: lo verifica una persona' : 'lo verifica una persona', ts: now() });
        }
      }
      writeJson(file(run.id, 'qa.json'), results);
      const failed = results.filter((r) => r.status === 'falla');
      const pend = results.filter((r) => r.status === 'pendiente');
      ledger(run, step, `${results.filter((r) => r.status === 'pasa').length} pasan, ${failed.length} fallan, ${pend.length} pendientes`);
      if (failed.length) {
        const subs = failed.map((r) => { const k = crit.find((x) => x.id === r.id)!; return correctionFrom(`Q${run.iteration}-${r.id}`, { title: `${r.id} ${k.titulo}`, detail: `Esperado: ${k.esperado}. Es bug si: ${k.bugSi}. Salida:\n${r.output}` }); });
        return sendBack(run, subs, { kind: 'criterion', ref: failed.map((r) => r.id).join(','), detail: failed.map((r) => `${r.id}: ${r.output.split('\n').slice(-2).join(' ')}`).join(' · '), signature: failed.map((r) => r.output).join('\n') });
      }
      if (pend.length) return { type: 'needInput', reason: `${pend.length} criterios los verifica una persona`, pending: { kind: 'manual', criteria: pend.map((r) => r.id) } };
      return { type: 'stepDone' };
    }

    if (step === 'release') {
      clearOut(run.id, 'release');
      await agent(run, step, releasePrompt(c), { cwd: runDir, allowed: [...READ, inRun] }, signal);
      if (!readJson<Out | null>(file(run.id, 'pr.json'), null)) throw new Error('release no dejó pr.json');
      ledger(run, step, 'Texto del PR listo. Revisa el diff y sube la rama cuando quieras');
      return { type: 'stepDone' };
    }
    throw new Error(`paso desconocido: ${step}`);
  }

  /** Adds correction subtasks (for a different agent than the one that reviewed) and goes back to implement. */
  function sendBack(run: Run, subs: Subtask[], reason: BackReason): RunEvent {
    const all = subtasks(run.id);
    for (const s of subs) if (!all.some((x) => x.id === s.id)) all.push(s);
    writeJson(file(run.id, 'subtareas.json'), all);
    ledger(run, run.step, `Regresa a implement: ${reason.detail.slice(0, 300)}`);
    return { type: 'goBack', to: 'implement', reason };
  }

  // ---------------------------------------------------------------- the loop of one run
  async function advance(id: string): Promise<void> {
    if (active.has(id)) return;
    const ctl = new AbortController(); active.set(id, ctl);
    const beat = setInterval(() => { const r = store.getRun(id); if (r && r.state === 'running') store.saveRun({ ...r, heartbeatAt: now() }); }, 30_000);
    try {
      for (;;) {
        let run = store.getRun(id);
        if (!run || run.state !== 'running' || !run.step || ctl.signal.aborted) break;
        const wait = run.automatic ? shouldWait(store.latestUsage(), config.automation.usageThreshold) : null;
        if (wait) { ledger(run, run.step, `Pausa: ${wait}`); apply(run, { type: 'limit', reason: wait }); break; }
        const ev = await execStep(run, ctl.signal);
        run = store.getRun(id)!;
        if (ctl.signal.aborted || run.state !== 'running') break;
        if (ev) {
          const next = apply(run, ev);
          if (next.state === 'done') ledger(next, null, 'Corrida terminada');
          if (next.state === 'awaiting') ledger(next, next.step, `Espera tu decisión: ${next.reason}`);
        }
      }
    } catch (err) {
      const run = store.getRun(id);
      const msg = (err as Error).message || String(err);
      if (run && run.state === 'running' && !ctl.signal.aborted) { ledger(run, run.step, `Error: ${msg}`); apply(run, { type: 'fail', reason: msg.slice(0, 300) }); }
    } finally {
      clearInterval(beat); active.delete(id);
    }
  }

  // ---------------------------------------------------------------- what a person does
  function start(key: string, routeChoice: RouteId | 'auto', automatic: boolean, title?: string): Run {
    if (!/^(SED|SSM|SSU)-\d+$/.test(key)) throw new Error('Escribe una clave de Jira válida (SED-NNNN).');
    if (store.listRuns({ active: true }).some((r) => r.key === key)) throw new Error(`${key} ya tiene una corrida activa.`);
    if (active.size >= MAX_ACTIVE) throw new Error(`Ya hay ${MAX_ACTIVE} corridas trabajando. Espera a que una termine.`);
    const id = `${key.toLowerCase()}-${crypto.randomBytes(3).toString('hex')}`;
    fs.mkdirSync(path.join(dirOf(id), 'out'), { recursive: true });
    fs.writeFileSync(file(id, 'ledger.md'), `# Libro de tareas · ${key}\n\n`);
    let run = createRun({ id, key, route: routeChoice === 'auto' ? 'completa' : routeChoice, routeChoice, machine: o.machine, now: now(), automatic, title: title || key });
    store.saveRun(run);
    ledger(run, null, `Corrida ${automatic ? 'automática' : 'iniciada por ti'} · ruta ${routeChoice === 'auto' ? 'automática' : routeChoice}`);
    run = apply(run, { type: 'start' });
    void advance(id);
    return run;
  }

  type Answer = { action: 'approve' | 'comment' | 'reply' | 'fix' | 'skip' | 'verify' | 'retry'; text?: string; ids?: string[]; results?: Record<string, 'pasa' | 'falla'> };
  function answer(id: string, a: Answer): Run {
    let run = store.getRun(id);
    if (!run) throw new Error('No existe esa corrida.');
    if (run.state !== 'awaiting') throw new Error('La corrida no espera una decisión.');
    const p = run.pending as Pending | null;
    const text = (a.text || '').trim().slice(0, 4000);
    if (text) fs.writeFileSync(file(id, 'feedback.txt'), text);
    ledger(run, run.step, `Tu decisión: ${a.action}${text ? ` — ${text.slice(0, 200)}` : ''}`);
    run = apply(run, { type: 'answer' });
    if (a.action === 'approve' && p && p.kind === 'plan') run = apply(run, { type: 'stepDone' });
    else if (a.action === 'skip') run = apply(run, { type: 'stepDone' });
    else if (a.action === 'fix' && p && p.kind === 'findings') {
      const chosen = p.findings.filter((f) => !a.ids || a.ids.includes(f.id));
      if (chosen.length) run = apply(run, sendBack(run, chosen.map((f) => correctionFrom(`R${run!.iteration}-${f.id}`, f)), { kind: 'finding', ref: chosen.map((f) => f.title).sort().join(' | ').slice(0, 200), detail: chosen.map((f) => f.title).join('; ') }));
      else run = apply(run, { type: 'stepDone' });
    } else if (a.action === 'verify' && a.results) {
      writeJson(file(id, 'qa-manual.json'), { ...readJson(file(id, 'qa-manual.json'), {}), ...a.results });
    } else if (a.action === 'retry' || (p && p.kind === 'question' && run.step === 'implement')) {
      // Blocked subtasks get another chance with the person's indication.
      const all = subtasks(id); for (const s of all) if (s.status === 'bloqueada') s.status = 'pendiente';
      writeJson(file(id, 'subtareas.json'), all);
    }
    void advance(id);
    return store.getRun(id)!;
  }
  function resume(id: string): Run {
    const run = store.getRun(id); if (!run) throw new Error('No existe esa corrida.');
    const r = apply(run, { type: 'resume' });
    void advance(id);
    return r;
  }
  function cancel(id: string): Run {
    const run = store.getRun(id); if (!run) throw new Error('No existe esa corrida.');
    active.get(id)?.abort();
    return apply(run, { type: 'cancel' });
  }
  async function push(id: string): Promise<string> {
    const run = store.getRun(id); if (!run) throw new Error('No existe esa corrida.');
    if (!run.branch || !/^(fix|feature)\//.test(run.branch)) throw new Error('La corrida no tiene una rama de ticket.');
    const dir = file(id, 'wt');
    if (!fs.existsSync(dir)) throw new Error('El worktree de la corrida ya no existe.');
    const r = await git(dir, ['push', '-u', 'origin', `HEAD:refs/heads/${run.branch}`], 10 * 60_000);
    if (r.code !== 0) throw new Error('git push: ' + tail((r.err || '') + r.out, 3));
    ledger(run, 'release', `Rama subida: ${run.branch}`);
    return run.branch;
  }
  async function cleanup(id: string): Promise<void> {
    const run = store.getRun(id); if (!run || !run.repo) return;
    const dir = file(id, 'wt');
    if (fs.existsSync(dir)) await remove({ repoDir: path.join(fb.reposDir, fb.repos[run.repo]), dir });
  }

  function artifacts(id: string): RunArtifacts {
    return {
      enrich: readText(file(id, 'enrich.md')), plan: readText(file(id, 'plan.md')), ticket: readJson(file(id, 'ticket.json'), null),
      criteria: readJson(file(id, 'criterios.json'), []), results: readJson(file(id, 'qa.json'), []), subtasks: subtasks(id),
      findings: readJson(file(id, 'findings.json'), []), diff: readText(file(id, 'diff.patch')), pr: readJson(file(id, 'pr.json'), null),
      ledger: readText(file(id, 'ledger.md')),
    };
  }

  // ---------------------------------------------------------------- automation (F5)
  let lastTick = 0;
  async function tick(force = false): Promise<string> {
    if (!force && (!config.automation.enabled || !inHours(config))) return 'fuera de horario o apagada';
    lastTick = Date.now();
    const usage = store.latestUsage();
    for (const r of store.listRuns({ active: true }).filter((x) => x.automatic && x.state === 'paused')) {
      if (!shouldWait(usage, config.automation.usageThreshold)) resume(r.id);
    }
    if (store.listRuns({ active: true }).some((r) => r.automatic && (r.state === 'running' || r.state === 'queued'))) return 'ya hay una corrida automática trabajando';
    if (shouldWait(usage, config.automation.usageThreshold)) return 'la ventana de 5 h está alta';
    let assigned;
    try { assigned = await fb.assigned(); } catch (err) { return 'no se pudo leer Jira: ' + (err as Error).message; }
    const seen = new Set(store.listRuns({ limit: 500 }).map((r) => r.key));
    const next = assigned.find((t) => !seen.has(t.key));
    if (!next) return 'no hay tickets asignados nuevos';
    start(next.key, 'auto', true, next.summary);
    return `inició ${next.key}`;
  }

  // ---------------------------------------------------------------- HTTP
  async function handle(req: Req, res: Res, url: URL): Promise<boolean> {
    if (url.pathname === '/api/v2/flows') {
      if (req.method === 'GET') { json(res, 200, { config, lastTick: lastTick ? new Date(lastTick).toISOString() : null }); return true; }
      if (req.method === 'POST') {
        if (!o.authorized(req)) { json(res, 403, { error: 'Falta el token.' }); return true; }
        config = saveConfig(configFile, await o.readBody(req).catch(() => ({})));
        json(res, 200, { config }); return true;
      }
    }
    if (url.pathname === '/api/v2/automation/tick' && req.method === 'POST') {
      if (!o.authorized(req)) { json(res, 403, { error: 'Falta el token.' }); return true; }
      json(res, 200, { result: await tick(true) }); return true;
    }
    const m = /^\/api\/v2\/runs(?:\/([\w-]{1,80})(?:\/(answer|resume|cancel|push|cleanup))?)?$/.exec(url.pathname);
    if (!m) return false;
    const [, id, action] = m;
    if (req.method === 'GET' && !id) { json(res, 200, { runs: store.listRuns({ limit: 200 }) }); return true; }
    if (!o.authorized(req)) { json(res, 403, { error: 'Falta el token. Abre la URL que imprimió el servidor.' }); return true; }
    try {
      if (req.method === 'POST' && !id) {
        const b = await o.readBody(req);
        const route = ['auto', 'rapida', 'completa'].includes(b.route) ? b.route : 'auto';
        json(res, 200, { run: start(String(b.key || '').trim().toUpperCase(), route, false, b.title ? String(b.title).slice(0, 140) : undefined) });
        return true;
      }
      if (req.method === 'GET' && id && !action) {
        const run = store.getRun(id);
        if (!run) { json(res, 404, { error: 'No existe esa corrida.' }); return true; }
        json(res, 200, { run, log: store.logOf(id), artifacts: artifacts(id), active: active.has(id) });
        return true;
      }
      if (req.method === 'POST' && id) {
        const b = await o.readBody(req).catch(() => ({}));
        if (action === 'answer') { json(res, 200, { run: answer(id, b as Answer) }); return true; }
        if (action === 'resume') { json(res, 200, { run: resume(id) }); return true; }
        if (action === 'cancel') { json(res, 200, { run: cancel(id) }); return true; }
        if (action === 'push') { json(res, 200, { branch: await push(id) }); return true; }
        if (action === 'cleanup') { await cleanup(id); json(res, 200, { ok: true }); return true; }
      }
      json(res, 404, { error: 'Ruta desconocida.' });
    } catch (err) { json(res, 400, { error: (err as Error).message }); }
    return true;
  }

  const timer = o.tickEveryMs === 0 ? null : setInterval(() => { void tick().catch(() => {}); }, o.tickEveryMs ?? 5 * 60_000);
  timer?.unref();
  function shutdown() { if (timer) clearInterval(timer); for (const c of active.values()) c.abort(); }
  return { handle, start, answer, resume, cancel, tick, artifacts, shutdown, config: () => config, isActive: (id: string) => active.has(id) };
}
