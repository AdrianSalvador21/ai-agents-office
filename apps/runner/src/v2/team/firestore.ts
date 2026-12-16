// Firebase over REST (no SDK, the runner keeps zero runtime dependencies): Google sign-in exchanged for a Firebase
// ID token (Identity Toolkit), its refresh (Secure Token), and Firestore documents (get, list, commit).
// Every request goes as the signed-in person, so the project's security rules decide what each one may do.

export interface FirebaseConfig { apiKey: string; projectId: string }
export interface FirebaseSession { idToken: string; refreshToken: string; email: string; uid: string; expiresAt: number }

type FsValue =
  | { nullValue: null } | { booleanValue: boolean } | { integerValue: string } | { doubleValue: number }
  | { stringValue: string } | { timestampValue: string } | { arrayValue: { values?: FsValue[] } } | { mapValue: { fields?: Record<string, FsValue> } };

const ISO = /^\d{4}-\d{2}-\d{2}T\d{2}:\d{2}:\d{2}(\.\d+)?(Z|[+-]\d{2}:\d{2})$/;

/** A JS value as a Firestore value (ISO strings become timestamps so they can be ordered). */
export function toValue(v: unknown): FsValue {
  if (v === null || v === undefined) return { nullValue: null };
  if (typeof v === 'boolean') return { booleanValue: v };
  if (typeof v === 'number') return Number.isInteger(v) ? { integerValue: String(v) } : { doubleValue: v };
  if (typeof v === 'string') return ISO.test(v) ? { timestampValue: new Date(v).toISOString() } : { stringValue: v };
  if (Array.isArray(v)) return { arrayValue: { values: v.map(toValue) } };
  if (typeof v === 'object') return { mapValue: { fields: toFields(v as Record<string, unknown>) } };
  return { stringValue: String(v) };
}
export function toFields(o: Record<string, unknown>): Record<string, FsValue> {
  const out: Record<string, FsValue> = {};
  for (const [k, v] of Object.entries(o)) if (v !== undefined) out[k] = toValue(v);
  return out;
}
export function fromValue(v: any): unknown {
  if (!v || typeof v !== 'object') return null;
  if ('nullValue' in v) return null;
  if ('booleanValue' in v) return v.booleanValue;
  if ('integerValue' in v) return Number(v.integerValue);
  if ('doubleValue' in v) return v.doubleValue;
  if ('stringValue' in v) return v.stringValue;
  if ('timestampValue' in v) return v.timestampValue;
  if ('arrayValue' in v) return (v.arrayValue.values || []).map(fromValue);
  if ('mapValue' in v) return fromFields(v.mapValue.fields || {});
  return null;
}
export function fromFields(f: Record<string, unknown>): Record<string, unknown> {
  const out: Record<string, unknown> = {};
  for (const [k, v] of Object.entries(f || {})) out[k] = fromValue(v);
  return out;
}

/** Splits a list into pieces whose JSON stays under `maxBytes` (a Firestore document holds 1 MiB). */
export function chunk<T>(items: T[], maxBytes = 700_000): T[][] {
  const out: T[][] = []; let cur: T[] = []; let size = 2;
  for (const it of items) {
    const n = Buffer.byteLength(JSON.stringify(it)) + 1;
    if (cur.length && size + n > maxBytes) { out.push(cur); cur = []; size = 2; }
    cur.push(it); size += n;
  }
  if (cur.length) out.push(cur);
  return out;
}

async function call(url: string, init: RequestInit): Promise<any> {
  const r = await fetch(url, { ...init, headers: { 'Content-Type': 'application/json', ...(init.headers || {}) } });
  const j = await r.json().catch(() => ({}));
  if (!r.ok) throw new Error(`${r.status} ${(j.error && (j.error.message || j.error.status)) || r.statusText}`);
  return j;
}

/** Google ID token (from the OAuth desktop flow) -> Firebase session. */
export async function signInWithGoogle(cfg: FirebaseConfig, googleIdToken: string): Promise<FirebaseSession> {
  const j = await call(`https://identitytoolkit.googleapis.com/v1/accounts:signInWithIdp?key=${encodeURIComponent(cfg.apiKey)}`, {
    method: 'POST', body: JSON.stringify({ postBody: `id_token=${encodeURIComponent(googleIdToken)}&providerId=google.com`, requestUri: 'http://localhost', returnSecureToken: true, returnIdpCredential: false }),
  });
  return { idToken: j.idToken, refreshToken: j.refreshToken, email: j.email, uid: j.localId, expiresAt: Date.now() + Number(j.expiresIn || 3600) * 1000 };
}
export async function refresh(cfg: FirebaseConfig, s: FirebaseSession): Promise<FirebaseSession> {
  const j = await call(`https://securetoken.googleapis.com/v1/token?key=${encodeURIComponent(cfg.apiKey)}`, {
    method: 'POST', body: JSON.stringify({ grant_type: 'refresh_token', refresh_token: s.refreshToken }),
  });
  return { ...s, idToken: j.id_token, refreshToken: j.refresh_token || s.refreshToken, expiresAt: Date.now() + Number(j.expires_in || 3600) * 1000 };
}

export class Firestore {
  private cfg: FirebaseConfig;
  private token: () => Promise<string>;
  constructor(cfg: FirebaseConfig, token: () => Promise<string>) { this.cfg = cfg; this.token = token; }
  private get base() { return `https://firestore.googleapis.com/v1/projects/${this.cfg.projectId}/databases/(default)/documents`; }
  private async auth() { return { Authorization: `Bearer ${await this.token()}` }; }

  async list(collection: string, pageSize = 200): Promise<{ id: string; data: Record<string, unknown> }[]> {
    const j = await call(`${this.base}/${collection}?pageSize=${pageSize}`, { method: 'GET', headers: await this.auth() });
    return (j.documents || []).map((d: any) => ({ id: String(d.name).split('/').pop(), data: fromFields(d.fields || {}) }));
  }
  async get(path: string): Promise<Record<string, unknown> | null> {
    try { const d = await call(`${this.base}/${path}`, { method: 'GET', headers: await this.auth() }); return fromFields(d.fields || {}); }
    catch (err) { if (/^404/.test((err as Error).message)) return null; throw err; }
  }
  /** Writes whole documents in one commit (each write counts once against the daily quota). */
  async commit(docs: { path: string; data: Record<string, unknown> }[]): Promise<void> {
    if (!docs.length) return;
    const name = (p: string) => `projects/${this.cfg.projectId}/databases/(default)/documents/${p}`;
    for (let i = 0; i < docs.length; i += 400) {
      await call(`${this.base}:commit`, { method: 'POST', headers: await this.auth(), body: JSON.stringify({ writes: docs.slice(i, i + 400).map((d) => ({ update: { name: name(d.path), fields: toFields(d.data) } })) }) });
    }
  }
}
