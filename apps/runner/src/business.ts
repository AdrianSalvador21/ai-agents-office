// The contract between the runner (platform) and a business. The runner owns the HTTP server, the console, live
// sessions and the library; a business supplies its data (/api/summary), its own routes, the skills the console
// may run, its personas and its background jobs. Nothing business-specific lives in apps/runner.
import type { Live, OfficeEvent, Summary } from '@office/core';
import type { Req, Res } from './util.ts';

/** How live sessions (Claude Code hook events) map to this business's characters. */
export interface LiveRules {
  /** Character id for a command, skill or subagent name ('' = none). */
  charFor(name: string): string;
  /** First command of a session that marks it as an automatic pipeline run. */
  pipelineCmds: RegExp;
  /** Subagents whose start/stop goes to the events feed (generic helpers would flood it). */
  feedAgents: RegExp;
}

/** Per-thread scratch space a persona may keep between turns (e.g. which invitations it already sent). */
export type PersonaState = Record<string, unknown>;
/** A console conversation that is not a skill: the business builds its prompts and tool list. */
export interface Persona {
  char: string;
  hint: string;
  /** Built-in tools (--tools). */
  builtins: string;
  /** --allowedTools list. */
  tools: string[];
  systemPrompt(): string;
  firstPrompt(request: string, state: PersonaState): Promise<string>;
  replyPrompt(text: string, state: PersonaState): Promise<string>;
}

/** What the runner lends to a business's routes: the console token check and the JSON body reader. */
export interface RequestContext {
  authorized(req: Req): boolean;
  readBody(req: Req): Promise<any>;
}

/** Live sessions and their feed lines, built by the runner before asking the business for its summary. */
export interface SummaryContext { live: Live; feed: OfficeEvent[] }

export interface BusinessRunner {
  id: string;
  /** Shown in the startup log ("Workspace de <label>: …"). */
  label: string;
  /** The business's workspace on this machine, or null when it was not found (data comes out empty). */
  workspace: string | null;
  /** Working directory of console runs; skills are read from <cwd>/.claude/skills. */
  cwd: string;
  live: LiveRules;
  /** Everything of /api/summary except generatedAt and source, in the order the payload lists it. */
  summary(ctx: SummaryContext): Promise<Omit<Summary, 'generatedAt' | 'source'>> | Omit<Summary, 'generatedAt' | 'source'>;
  /**
   * Business routes. Returns false when the path is not its own (or the method is not one it serves), so the
   * runner goes on with the read-only checks and static files.
   */
  handle(req: Req, res: Res, url: URL, ctx: RequestContext): Promise<boolean>;
  /** Skill -> character id of the skills the console may run (fixed allowlist). */
  runnable: Record<string, string>;
  personas: Record<string, Persona>;
  /** Pollers and prefetches; called once when the server starts. */
  start(): void;
  /** The v2 flow engine's view of this business (repos, guardrails, assigned tickets). */
  flow?: FlowBusiness;
}

/** A ticket the automation may pick up (assigned to the person, in the current sprint, not done). */
export interface AssignedTicket { key: string; summary: string; type: string | null; parent: string | null; status: string | null; labels: string[] }

/**
 * What the v2 flow engine needs from a business: where its repos are, which branch work starts from, what a change
 * may never touch, and which tickets are assigned to the person (for the automation).
 */
export interface FlowBusiness {
  /** Repo slug (as the triage labels it, ia-repo-<slug>) -> folder under reposDir. */
  repos: Record<string, string>;
  reposDir: string;
  /** Remote branch new work starts from (origin/<baseBranch>). */
  baseBranch: string;
  /** Repos that install with yarn instead of npm. */
  yarn: string[];
  /** Files a change may never touch (lockfiles, env, CI, build config). */
  forbiddenPaths: RegExp;
  /** Every changed file must match this (e.g. ^src/). */
  allowedPaths: RegExp;
  /** Patterns that may not appear in added lines (secrets, new network calls, eval…). */
  forbiddenAdded: RegExp[];
  /** Subagent the enrich step delegates the heavy reading to, if the workspace has one. */
  investigator: string | null;
  /** Tickets assigned to the person that the automation may pick up. */
  assigned(): Promise<AssignedTicket[]>;
}
