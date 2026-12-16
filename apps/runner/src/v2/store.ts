// Where v2 keeps its state. `Store` is the contract; `SqliteStore` is the local implementation (node:sqlite, a single
// file under the office state dir). The team phase adds a Firebase implementation without changing its callers.
import { DatabaseSync } from 'node:sqlite';
import type { MessageRole, Run, RunLogEntry, SessionInfo, SessionMessage, UsageSnapshot } from '@office/core';

export type StoreTopic = 'runs' | 'usage' | 'sessions';

/** A file the importer already read, so it is only read again when it grows or changes. */
export interface ImportMark { size: number; mtimeMs: number; sessionId: string }

export interface Store {
  saveRun(run: Run): void;
  getRun(id: string): Run | null;
  /** Newest first. `active` leaves out done, failed and cancelled runs. */
  listRuns(opts?: { active?: boolean; limit?: number }): Run[];
  log(runId: string, type: string, payload: Record<string, unknown>, ts: string): void;
  logOf(runId: string, limit?: number): RunLogEntry[];
  recordUsage(u: UsageSnapshot): void;
  latestUsage(): UsageSnapshot | null;
  saveSession(s: SessionInfo): void;
  getSession(id: string): SessionInfo | null;
  /** The app or imported session for a Claude Code session id. */
  sessionByClaudeId(claudeSessionId: string): SessionInfo | null;
  /** Newest first. `sources` filters; `q` matches the title or the key. */
  listSessions(opts?: { sources?: SessionInfo['source'][]; q?: string; limit?: number }): SessionInfo[];
  addMessage(sessionId: string, role: MessageRole, text: string, ts: string): SessionMessage;
  messagesOf(sessionId: string, opts?: { afterId?: number; limit?: number }): SessionMessage[];
  /** Replaces an imported session and all its messages at once. */
  replaceImported(s: SessionInfo, messages: { role: MessageRole; text: string; ts: string }[], mark: { file: string } & ImportMark): void;
  importMark(file: string): ImportMark | null;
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
CREATE TABLE IF NOT EXISTS sessions (id TEXT PRIMARY KEY, claude_id TEXT, source TEXT NOT NULL, title TEXT NOT NULL, key TEXT, updated_at TEXT NOT NULL, data TEXT NOT NULL);
CREATE INDEX IF NOT EXISTS sessions_updated ON sessions(updated_at);
CREATE INDEX IF NOT EXISTS sessions_claude ON sessions(claude_id);
CREATE TABLE IF NOT EXISTS messages (id INTEGER PRIMARY KEY AUTOINCREMENT, session_id TEXT NOT NULL, ts TEXT NOT NULL, role TEXT NOT NULL, text TEXT NOT NULL);
CREATE INDEX IF NOT EXISTS messages_session ON messages(session_id, id);
CREATE TABLE IF NOT EXISTS import_marks (file TEXT PRIMARY KEY, size INTEGER NOT NULL, mtime_ms REAL NOT NULL, session_id TEXT NOT NULL);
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

  saveSession(s: SessionInfo): void {
    this.upsertSession(s);
    this.changed('sessions');
  }
  private upsertSession(s: SessionInfo): void {
    this.db.prepare('INSERT INTO sessions (id, claude_id, source, title, key, updated_at, data) VALUES (?, ?, ?, ?, ?, ?, ?) ON CONFLICT(id) DO UPDATE SET claude_id = excluded.claude_id, source = excluded.source, title = excluded.title, key = excluded.key, updated_at = excluded.updated_at, data = excluded.data')
      .run(s.id, s.claudeSessionId, s.source, s.title, s.key, s.updatedAt, JSON.stringify(s));
  }
  getSession(id: string): SessionInfo | null {
    const row = this.db.prepare('SELECT data FROM sessions WHERE id = ?').get(id) as { data: string } | undefined;
    return row ? (JSON.parse(row.data) as SessionInfo) : null;
  }
  sessionByClaudeId(claudeSessionId: string): SessionInfo | null {
    const row = this.db.prepare("SELECT data FROM sessions WHERE claude_id = ? ORDER BY CASE source WHEN 'app' THEN 0 ELSE 1 END LIMIT 1").get(claudeSessionId) as { data: string } | undefined;
    return row ? (JSON.parse(row.data) as SessionInfo) : null;
  }
  listSessions(opts: { sources?: SessionInfo['source'][]; q?: string; limit?: number } = {}): SessionInfo[] {
    const where: string[] = []; const args: (string | number)[] = [];
    if (opts.sources && opts.sources.length) { where.push(`source IN (${opts.sources.map(() => '?').join(',')})`); args.push(...opts.sources); }
    if (opts.q && opts.q.trim()) { where.push('(title LIKE ? OR key LIKE ?)'); const q = '%' + opts.q.trim() + '%'; args.push(q, q); }
    const sql = `SELECT data FROM sessions ${where.length ? 'WHERE ' + where.join(' AND ') : ''} ORDER BY updated_at DESC LIMIT ?`;
    return (this.db.prepare(sql).all(...args, opts.limit ?? 100) as { data: string }[]).map((r) => JSON.parse(r.data) as SessionInfo);
  }
  addMessage(sessionId: string, role: MessageRole, text: string, ts: string): SessionMessage {
    const r = this.db.prepare('INSERT INTO messages (session_id, ts, role, text) VALUES (?, ?, ?, ?)').run(sessionId, ts, role, text);
    return { id: Number(r.lastInsertRowid), sessionId, ts, role, text };
  }
  messagesOf(sessionId: string, opts: { afterId?: number; limit?: number } = {}): SessionMessage[] {
    const rows = this.db.prepare('SELECT id, session_id, ts, role, text FROM messages WHERE session_id = ? AND id > ? ORDER BY id LIMIT ?')
      .all(sessionId, opts.afterId ?? 0, opts.limit ?? 5000) as { id: number; session_id: string; ts: string; role: MessageRole; text: string }[];
    return rows.map((r) => ({ id: r.id, sessionId: r.session_id, ts: r.ts, role: r.role, text: r.text }));
  }
  replaceImported(s: SessionInfo, messages: { role: MessageRole; text: string; ts: string }[], mark: { file: string } & ImportMark): void {
    this.db.exec('BEGIN');
    try {
      this.upsertSession(s);
      this.db.prepare('DELETE FROM messages WHERE session_id = ?').run(s.id);
      const ins = this.db.prepare('INSERT INTO messages (session_id, ts, role, text) VALUES (?, ?, ?, ?)');
      for (const m of messages) ins.run(s.id, m.ts, m.role, m.text);
      this.db.prepare('INSERT INTO import_marks (file, size, mtime_ms, session_id) VALUES (?, ?, ?, ?) ON CONFLICT(file) DO UPDATE SET size = excluded.size, mtime_ms = excluded.mtime_ms, session_id = excluded.session_id')
        .run(mark.file, mark.size, mark.mtimeMs, mark.sessionId);
      this.db.exec('COMMIT');
    } catch (err) { this.db.exec('ROLLBACK'); throw err; }
    this.changed('sessions');
  }
  importMark(file: string): ImportMark | null {
    const r = this.db.prepare('SELECT size, mtime_ms, session_id FROM import_marks WHERE file = ?').get(file) as { size: number; mtime_ms: number; session_id: string } | undefined;
    return r ? { size: r.size, mtimeMs: r.mtime_ms, sessionId: r.session_id } : null;
  }
  onChange(cb: (topic: StoreTopic) => void): () => void {
    this.subs.add(cb);
    return () => { this.subs.delete(cb); };
  }
  close(): void { this.db.close(); }
}
