// @office/core — the contracts shared by the runner, the engine, the web app and every business.
// Two kinds of types live here:
//   1. The office manifest: what a business declares (rooms, characters, where they sit, what they do).
//   2. The API payloads the runner serves and the web app reads.

// ================================================================ office manifest
export type Vec2 = [number, number];
export type Pose = 'sit' | 'stand' | 'sofa' | 'stool' | 'bean';
export type Anim =
  | 'type' | 'typeSlow' | 'write' | 'browse' | 'board' | 'sip' | 'chat' | 'paddle' | 'arcade' | 'foos' | 'pad' | 'rest' | 'look' | 'tablet';

/** A place a character can be: the room it belongs to, where it stands, which way it faces and what it does there. */
export interface Spot {
  room: string;
  pos: Vec2;
  face: number;
  pose: Pose;
  anim: Anim;
  /** Waypoints inside the room, after its door, to reach pos without walking through furniture. */
  via?: Vec2[];
  /** Another spot that makes this one a pair (ping-pong). */
  pair?: string;
}

export type RoomKind = 'games' | 'war' | 'dir' | 'kitchen' | 'lab' | 'open' | 'recep' | 'lounge';
export interface RoomDef {
  id: string;
  kind: RoomKind;
  name: string;
  short: string;
  x0: number; x1: number; z0: number; z1: number;
  /** x of the door on the corridor (z = 0). */
  door: number;
}

export interface Look { skin: number; hair: number; shirt: number; legs: number }

export interface CharacterDef {
  id: string;
  /** "Sofía · Spec writer" */
  name: string;
  person: string;
  title: string;
  role: string;
  /** Name-tag dot colour (CSS). */
  dot: string;
  /** What the character runs from the chat (a skill name, or a persona id). */
  skill?: string;
  /** What it does, in plain words. */
  does?: string;
  /** What you can ask it for (Equipo list). */
  ask?: string;
  look: Look;
  /** Accessory the engine draws on the body (hat, glasses, tablet…). */
  accessory?: string;
  /** Where it works when it is busy. */
  station?: Spot;
  /** Its desk in the open space, if it has one. */
  desk?: { x: number; z: number; via: Vec2[] };
  /** Where it spends its free time when it is a "skill" character: its station, or a spot of its own. */
  home?: 'station' | Spot;
  /** First activity when the office loads. */
  start?: string;
}

export interface OfficeManifest {
  id: string;
  name: string;
  /** Small subtitle under the office title. */
  tagline: string;
  rooms: RoomDef[];
  characters: CharacterDef[];
  /** The person whose office it is (works at the boss desk, takes breaks, has lunch). */
  boss: { name: string; dot: string; look: Look; desk: Spot };
  /** Characters with a "home" spend most of their free time there. */
  skillCharacters: string[];
  /** Behaviours the engine runs for this office. */
  routines: {
    /** Boss leaves the desk every N minutes of the wall clock for M minutes. */
    pomodoro?: { every: number; breakMinutes: number; spots: [string, string][] };
    /** The boss and one character have lunch together at these stools. */
    lunch?: { from: number; to: number; bossSpot: string; partner: string; partnerSpot: string };
    /** The planner: a character that wanders and uses a tablet while it works. */
    planner?: { id: string; homeShare: number; spots: string[] };
    /** A dog with its bed. */
    pet?: { bed: Vec2; color: number; collar: number };
  };
}

// ================================================================ API: /api/summary
export type Status = 'ok' | 'fail' | 'info' | 'warn';

export interface OfficeEvent {
  ts: string;
  pipeline: string;
  kind: 'run' | 'note';
  key: string | null;
  result?: string;
  status: Status;
  label: string;
  detail: string;
  meta: Record<string, unknown>;
  chars?: string;
}

export interface Counter {
  today: number; todayOk: number; todayFail: number; week: number; ok: number; fail: number; total: number;
  lastTs: string | null; lastLabel: string | null; lastStatus: Status | null;
}

export interface SprintRef { id: number; name: string; boardId: number | null; start: string | null; end: string | null; state: string }
export type Scope = 'actual' | 'anterior' | 'fix' | 'fuera' | null;

export interface Ticket {
  key: string;
  stages: string[];
  stage?: string;
  status?: Status;
  ts: string;
  pipeline: string;
  branch?: string | null;
  repo?: string;
  prTitle?: string;
  summary?: string;
  jiraStatus?: string;
  jiraDone?: boolean;
  labels?: string[];
  type?: string;
  phase: 'nuevo' | 'triado' | 'resuelto' | 'spec' | 'pr' | 'implementado' | 'fallido' | 'sinfront';
  scope: Scope;
}

export interface Spec {
  key: string;
  discipline: string;
  folder: string;
  path: string;
  title: string | null;
  status: string | null;
  statusRaw: string | null;
  date: string | null;
  objective: string | null;
  expected: string | null;
  mtime: string;
  subtask: boolean;
  jira: string | null;
  branch: string | null;
  criteria: { done: number; total: number } | null;
  validation: { date: string; ok: number; warn: number; fail: number; total: number } | null;
  parentKey: string | null;
  progress: string;
  pct: number;
  next: string | null;
  group: string;
  jiraStatus: string | null;
  scope: Scope;
}

export interface LiveSession {
  id: string; kind: 'pipeline' | 'headless' | 'interactive'; dir: string | null; alive: boolean;
  started: string | null; ended: string | null; last: string | null;
  current: { name: string; since: string } | null;
  agents: { agent: string; since: string }[];
}
export interface Live {
  sessions: LiveSession[];
  activeAgents: { agent: string; session: string; since: string }[];
  activeSkills: { skill: string; session: string; kind: string; since: string }[];
  recentAgentStops: { agent: string; session: string; at: string }[];
}

export interface TaskInfo { state: string; next: string | null; last: string | null; lastResult: string | null; at: string | null }
export interface ActionLog { ts: string; target: string; action: string; result: string; error?: string }

export interface Summary {
  generatedAt: string;
  source: 'real' | 'mock';
  jiraUrl: string | null;
  counters: { triage: Counter; autoimpl: Counter };
  events: OfficeEvent[];
  tickets: Ticket[];
  active: { pipeline: string; key: string; since: string }[];
  cycleRunning: boolean;
  daily: { date: string | null; count: number | null } | null;
  autoimplRuns: unknown[];
  specs: Spec[];
  live: Live;
  jira: { state: string; reason: string | null; at: string | null; count: number; fresh: number };
  sprint:
    | { state: 'ok'; current: SprintRef | null; previous: SprintRef | null; at: string; size: number; tickets: Record<string, number>; specs: Record<string, number> }
    | { state: 'off'; reason: string };
  automation: {
    triage: TaskInfo & { schedule: { intervalMin: number; startAt: string; startHour: number; endHour: number; days: string }; lastAction: ActionLog | null };
    autoimpl: { enabled: boolean; paused: boolean; lastAction: ActionLog | null };
    dailyCap: number;
    lastAction: ActionLog | null;
  };
}

// ================================================================ API: /api/console
export interface ConsoleSkill { skill: string; char: string; hint: string; persona?: boolean }
export interface ConsoleThread {
  id: string; skill: string; char: string; arg: string;
  status: 'thinking' | 'waiting' | 'done' | 'error' | 'cancelled';
  created: string; updated: string; note: string | null; turns: number; cost: number; running: boolean; resumable: boolean;
}
export type ConsoleEvent =
  | { type: 'hello'; thread: ConsoleThread }
  | { type: 'init' }
  | { type: 'user'; text: string }
  | { type: 'text'; text: string }
  | { type: 'tool'; label: string; target: string }
  | { type: 'note'; text: string }
  | { type: 'status'; status: ConsoleThread['status']; note: string | null }
  | { type: 'result'; turns: number; cost: number; error: string | null };

// ================================================================ API: /api/myday
export interface HoursBlock { id: string; key: string; activity: string; start: string; minutes: number; why: string; source: string; summary: string | null; worklogId: string | null; edited?: boolean }
export interface HoursDay {
  date: string; version: number; proposedAt: string; locked: boolean; written: boolean; writtenAt?: string; trigger?: string; errors?: string[];
  existing: { key: string; start: string; minutes: number; auto: boolean }[];
  existingMinutes: number; notes: string[]; totalMinutes: number; blocks: HoursBlock[];
  signals: Record<string, unknown>;
}
export interface Daily {
  date: string; label: string; text: string; origin: string | null; generated: string | null;
  generatedAt: string | null; savedAt: string | null; sources: { src: string; text: string }[]; cost: number | null;
}
export interface MeetingPrep { status: 'ok' | 'running' | 'error' | 'skipped'; text: string | null; error: string | null; auto: boolean; cost: number | null; createdAt: string | null }
export interface Meeting { index: number; subject: string; start: string; end: string; preparable: boolean; prep: MeetingPrep | null }
export interface HoursHistory { date: string; before: boolean; skipped: boolean; written: boolean; trigger: string | null; totalMinutes: number; errors: number; manualMinutes: number; summaryText: string }
export interface MyDayState {
  date: string; label: string; today: string; paused: boolean;
  task: { state: string; next: string | null };
  busy: string[];
  working: { what: string; since: string } | null;
  daily: Daily | null;
  hours: HoursDay | null; skipped: boolean; skippedDays: string[];
  hoursHistory: HoursHistory[];
  rules: { dailyKey: string; end: string };
  briefing: { date: string; label: string; since: { key: string; kind: string; text: string }[]; agenda: unknown; sprintOpen: number | null } | null;
  meetings: Meeting[];
  agendaState: string;
}
export interface DailySummary { date: string; label: string; origin: string | null; text: string; first: string }

// ================================================================ API: /api/library
export interface Book {
  id: number; title: string; author: string; died?: number | null; kind?: string; blurb?: string; ready?: boolean;
  publicDomainMx?: boolean; progress?: { page: number; pages: number; title: string; author: string; at: string } | null;
}
export interface LibraryState { books: Book[]; others: Book[]; rule: string }
export interface BookText { id: number; title: string; author: string; pages: string[][]; page: number }
export * from './engine.ts';
