// Where v2 keeps its state. `Store` is the contract; `SqliteStore` is the local implementation (node:sqlite, a single
// file under the office state dir). The team phase adds a Firebase implementation without changing its callers.
import { DatabaseSync } from 'node:sqlite';
import type { Run, RunLogEntry, UsageSnapshot } from '@office/core';

export type StoreTopic = 'runs' | 'usage';

export interface Store {
  saveRun(run: Run): void;
  getRun(id: string): Run | null;
  /** Newest first. `active` leaves out done, failed and cancelled runs. */
  listRuns(opts?: { active?: boolean; limit?: number }): Run[];
  log(runId: string, type: string, payload: Record<string, unknown>, ts: string): void;
  logOf(runId: string, limit?: number): RunLogEntry[];
  recordUsage(u: UsageSnapshot): void;
  latestUsage(): UsageSnapshot | null;
  /** Called after every write, with what changed. Returns the unsubscribe function. */
  onChange(cb: (topic: StoreTopic) => void): () => void;
  close(): void;
}

const SCHEMA = `
CREATE TABLE IF NOT EXISTS runs (id TEXT PRIMARY KEY, key TEXT NOT NULL, state TEXT NOT NULL, updated_at TEXT NOT NULL, data TEXT NOT NULL);
CREATE INDEX IF NOT EXISTS runs_updated ON runs(updated_at);
CREATE TABLE IF NOT EXISTS run_log (id INTEGER PRIMARY KEY AUTOINCREMENT, run_id TEXT NOT NULL, ts TEXT NOT NULL, type TEXT NOT NULL, payload TEXT NOT NULL);
CREATE INDEX IF NOT EXISTS run_log_run ON run_log(run_id, id);
CREATE TABLE IF NOT EXISTS usage (id INTEGER PRIMARY KEY AUTOINCREMENT, ts TEXT NOT NULL, data TEXT NOT NULL);
`;
const FINAL = "('done','failed','cancelled')";

export class SqliteStore implements Store {
  private db: DatabaseSync;
  private subs = new Set<(topic: StoreTopic) => void>();

  /** `file` is a path, or ':memory:' for tests. */
  constructor(file: string) {
    this.db = new DatabaseSync(file);
    this.db.exec('PRAGMA journal_mode = WAL;');
    this.db.exec(SCHEMA);
  }

  private changed(topic: StoreTopic): void {
    for (const cb of this.subs) { try { cb(topic); } catch { /* a broken listener never breaks a write */ } }
  }

  saveRun(run: Run): void {
    this.db.prepare('INSERT INTO runs (id, key, state, updated_at, data) VALUES (?, ?, ?, ?, ?) ON CONFLICT(id) DO UPDATE SET key = excluded.key, state = excluded.state, updated_at = excluded.updated_at, data = excluded.data')
      .run(run.id, run.key, run.state, run.updatedAt, JSON.stringify(run));
    this.changed('runs');
  }
  getRun(id: string): Run | null {
    const row = this.db.prepare('SELECT data FROM runs WHERE id = ?').get(id) as { data: string } | undefined;
    return row ? (JSON.parse(row.data) as Run) : null;
  }
  listRuns(opts: { active?: boolean; limit?: number } = {}): Run[] {
    const where = opts.active ? `WHERE state NOT IN ${FINAL}` : '';
    const rows = this.db.prepare(`SELECT data FROM runs ${where} ORDER BY updated_at DESC LIMIT ?`).all(opts.limit ?? 200) as { data: string }[];
    return rows.map((r) => JSON.parse(r.data) as Run);
  }
  log(runId: string, type: string, payload: Record<string, unknown>, ts: string): void {
    this.db.prepare('INSERT INTO run_log (run_id, ts, type, payload) VALUES (?, ?, ?, ?)').run(runId, ts, type, JSON.stringify(payload));
    this.changed('runs');
  }
  logOf(runId: string, limit = 500): RunLogEntry[] {
    const rows = this.db.prepare('SELECT id, run_id, ts, type, payload FROM run_log WHERE run_id = ? ORDER BY id DESC LIMIT ?').all(runId, limit) as
      { id: number; run_id: string; ts: string; type: string; payload: string }[];
    return rows.reverse().map((r) => ({ id: r.id, runId: r.run_id, ts: r.ts, type: r.type, payload: JSON.parse(r.payload) }));
  }
  recordUsage(u: UsageSnapshot): void {
    this.db.prepare('INSERT INTO usage (ts, data) VALUES (?, ?)').run(u.ts, JSON.stringify(u));
    // Keep a week of samples; usage is a gauge, not a history to audit.
    this.db.prepare("DELETE FROM usage WHERE ts < ?").run(new Date(Date.parse(u.ts) - 7 * 86_400_000).toISOString());
    this.changed('usage');
  }
  latestUsage(): UsageSnapshot | null {
    const row = this.db.prepare('SELECT data FROM usage ORDER BY id DESC LIMIT 1').get() as { data: string } | undefined;
    return row ? (JSON.parse(row.data) as UsageSnapshot) : null;
  }
  onChange(cb: (topic: StoreTopic) => void): () => void {
    this.subs.add(cb);
    return () => { this.subs.delete(cb); };
  }
  close(): void { this.db.close(); }
}
