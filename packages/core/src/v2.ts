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
  createdAt: string;
  updatedAt: string;
  heartbeatAt: string | null;
}

export type RunEvent =
  | { type: 'start' }
  | { type: 'stepDone' }
  | { type: 'goBack'; to: StepId; reason: BackReason }
  | { type: 'needInput'; reason: string }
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
