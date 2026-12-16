// Contracts of the v2 app (agent flow): runs and their state machine, plan usage and the machine that runs them.
// Shared by the runner (writes them) and the web app (shows them).

/** Steps a run can go through. A route is an ordered subset of them. */
export type StepId = 'enrich' | 'plan' | 'critico' | 'implement' | 'integrador' | 'code-review' | 'qa' | 'release';
export type RouteId = 'rapida' | 'completa';

export const ROUTES: Record<RouteId, StepId[]> = {
  completa: ['enrich', 'plan', 'implement', 'integrador', 'code-review', 'qa', 'release'],
  rapida: ['enrich', 'critico', 'implement', 'integrador', 'code-review', 'release'],
};

/**
 * queued → running ⇄ awaiting (waits for a person) → … → done.
 * paused: hit a usage or turn limit. stale: the machine stopped sending heartbeats. failed / cancelled: final.
 */
export type RunState = 'queued' | 'running' | 'awaiting' | 'paused' | 'stale' | 'failed' | 'done' | 'cancelled';

/** Why a run went back to an earlier step. `ref` names what failed (C-7, a finding id, "lint"). */
export interface BackReason {
  kind: 'criterion' | 'finding' | 'qa' | 'integrator';
  ref: string;
  detail: string;
  /** Normalized failure output; the same ref failing twice with the same signature stops the loop. */
  signature?: string;
}

export interface Run {
  id: string;
  /** Jira key (SED-NNNN) or a conversation id for ideas. */
  key: string;
  /** Parent story when `key` is a subtask (its spec and branch are used). */
  parentKey: string | null;
  route: RouteId;
  steps: StepId[];
  state: RunState;
  step: StepId | null;
  /** Lap number, starting at 1; a go-back to an earlier step starts the next lap. */
  iteration: number;
  machine: string;
  /** Human-readable reason while awaiting / paused / failed. */
  reason: string | null;
  /** Last failure signature per ref, to detect the same failure twice in a row. */
  lastFailures: Record<string, string>;
  automatic: boolean;
  /** What the run waits for while awaiting (null otherwise). */
  pending: Pending | null;
  /** Route asked for at start; 'auto' lets enrich decide between rapida and completa. */
  routeChoice: RouteId | 'auto';
  /** Branch of the work, once the worktree exists. */
  branch: string | null;
  /** Repo slug the work happens in (backoffice, webjobboard…). */
  repo: string | null;
  title: string;
  createdAt: string;
  updatedAt: string;
  heartbeatAt: string | null;
}

export type RunEvent =
  | { type: 'start' }
  | { type: 'stepDone' }
  | { type: 'goBack'; to: StepId; reason: BackReason }
  | { type: 'needInput'; reason: string; pending?: Pending }
  | { type: 'answer' }
  | { type: 'limit'; reason: string }
  | { type: 'lost' }
  | { type: 'resume' }
  | { type: 'fail'; reason: string }
  | { type: 'cancel' };

/** One entry of a run's history (the ledger shown in the session view). */
export interface RunLogEntry { id: number; runId: string; ts: string; type: string; payload: Record<string, unknown> }

/** Plan usage as reported by Claude Code's rate_limit_event (utilization 0–1). */
export interface UsageWindow { pct: number; resetsAt: string | null }
export interface UsageSnapshot {
  ts: string;
  status: string;
  fiveHour: UsageWindow | null;
  sevenDay: UsageWindow | null;
  /** Where it came from: a console conversation, a run, or a manual probe. */
  source: string;
}

export interface MachineInfo {
  name: string;
  claudeVersion: string | null;
  /** 'plan' when Claude Code uses the logged-in subscription, 'apiKey' with ANTHROPIC_API_KEY, null if unknown. */
  auth: 'plan' | 'apiKey' | null;
  maxConcurrent: number;
}

/** /api/v2/state: everything the v2 pages need besides /api/summary. */
export interface V2State {
  generatedAt: string;
  machine: MachineInfo;
  usage: UsageSnapshot | null;
  runs: Run[];
  /** Most recent sessions (no messages), newest first. */
  sessions: SessionInfo[];
  team: TeamStatus | null;
}

// ---------------------------------------------------------------- sessions (F2)
/** What a session is for. Imported terminal sessions get the closest mode from their first prompt. */
export type SessionMode = 'idea' | 'ticket' | 'spec' | 'pregunta';
/** app: started from v2. terminal: your interactive Claude Code sessions. headless: other `claude -p` runs. */
export type SessionSource = 'app' | 'terminal' | 'headless';
export type SessionStatus = 'thinking' | 'waiting' | 'idle' | 'error' | 'cancelled';

export interface SessionInfo {
  id: string;
  /** Claude Code session id (the .jsonl name); null until the first turn starts. */
  claudeSessionId: string | null;
  mode: SessionMode;
  source: SessionSource;
  title: string;
  key: string | null;
  branch: string | null;
  /** Where Claude runs for this session (a resumed terminal session keeps its own folder). */
  cwd: string;
  status: SessionStatus;
  note: string | null;
  model: string | null;
  turns: number;
  costUsd: number;
  messages: number;
  createdAt: string;
  updatedAt: string;
  /** Can be continued from the app (has a Claude session and a folder that still exists). */
  resumable: boolean;
  /** Where an imported session came from, once it is continued from the app. */
  origin?: SessionSource;
}

export type MessageRole = 'user' | 'assistant' | 'tool' | 'note';
export interface SessionMessage {
  id: number;
  sessionId: string;
  ts: string;
  role: MessageRole;
  /** Markdown for user/assistant; "Leyendo · archivo.md" for tools. */
  text: string;
}

export interface StartSession { mode: SessionMode; text: string; model?: 'haiku' | 'sonnet' | 'opus' }

// ---------------------------------------------------------------- flows (F3–F5)
/** What an awaiting run needs from a person. */
export type Pending =
  | { kind: 'plan' }
  | { kind: 'question'; step: StepId; question: string; options?: string[] }
  | { kind: 'findings'; findings: Finding[] }
  | { kind: 'manual'; criteria: string[] }
  | { kind: 'stop'; why: string };

export type Severity = 'alta' | 'media' | 'baja';
export interface Finding { id: string; reviewer: 'seguridad' | 'calidad'; severity: Severity; file: string; line: number | null; title: string; detail: string }

export type CriterionType = 'test' | 'comando' | 'api' | 'navegador' | 'manual';
export interface Criterion { id: string; titulo: string; tipo: CriterionType; comando?: string; esperado: string; bugSi: string; correDespues?: string[] }
export interface CriterionResult { id: string; status: 'pasa' | 'falla' | 'pendiente'; exit: number | null; output: string; ts: string; evidence?: string }

export interface Subtask { id: string; title: string; files: string[]; detail: string; status: 'pendiente' | 'hecha' | 'bloqueada'; kind: 'plan' | 'correccion'; reason?: string }

export type Effort = 'low' | 'medium' | 'high' | 'xhigh' | 'max';
export type ModelId = 'haiku' | 'sonnet' | 'opus';
export interface StepConfig { model: ModelId; effort: Effort; maxTurns: number }
export interface FlowConfig {
  routes: Record<RouteId, Partial<Record<StepId, StepConfig>>>;
  automation: {
    enabled: boolean;
    /** Weekdays only, local hours [start, end). */
    startHour: number; endHour: number;
    /** Pause automatic steps when the 5-hour window passes this (0–1). */
    usageThreshold: number;
    /** Use ANTHROPIC_API_KEY (--bare) for automatic runs instead of the plan. */
    useApiKey: boolean;
  };
}

/** Everything a run produced, read from its folder. */
export interface RunArtifacts {
  enrich: string | null;
  plan: string | null;
  ticket: Record<string, unknown> | null;
  criteria: Criterion[];
  results: CriterionResult[];
  subtasks: Subtask[];
  findings: Finding[];
  diff: string | null;
  pr: { title: string; description: string } | null;
  ledger: string | null;
}

// ---------------------------------------------------------------- team (F7)
export interface TeamMember {
  email: string; machine: string; auth: 'plan' | 'apiKey' | null; claudeVersion: string | null;
  fiveHour: number | null; sevenDay: number | null; activeRuns: number; updatedAt: string;
}
export interface TeamStatus {
  /** office.config.json has a "team" section. */
  configured: boolean;
  /** Email of the person this machine is signed in as, or null. */
  signedIn: string | null;
  members: TeamMember[];
  lastSync: string | null;
  error: string | null;
}
