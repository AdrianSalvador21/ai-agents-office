// Google sign-in for a desktop app: the browser goes to Google's consent page and comes back to the runner on
// 127.0.0.1 with a code; the runner exchanges it (PKCE) for a Google ID token. A desktop client's secret is not
// confidential by Google's own rules; it lives in office.config.json, which is not committed.
import crypto from 'node:crypto';

export interface OAuthClient { clientId: string; clientSecret: string }
export interface Pkce { verifier: string; challenge: string; state: string }

const b64url = (b: Buffer) => b.toString('base64').replace(/\+/g, '-').replace(/\//g, '_').replace(/=+$/, '');
export function newPkce(): Pkce {
  const verifier = b64url(crypto.randomBytes(32));
  return { verifier, challenge: b64url(crypto.createHash('sha256').update(verifier).digest()), state: b64url(crypto.randomBytes(16)) };
}

export function authUrl(c: OAuthClient, redirectUri: string, p: Pkce, loginHint?: string): string {
  const q = new URLSearchParams({
    client_id: c.clientId, redirect_uri: redirectUri, response_type: 'code', scope: 'openid email',
    code_challenge: p.challenge, code_challenge_method: 'S256', state: p.state, prompt: 'select_account',
  });
  if (loginHint) q.set('login_hint', loginHint);
  return `https://accounts.google.com/o/oauth2/v2/auth?${q}`;
}

/** Code -> Google ID token. */
export async function exchange(c: OAuthClient, redirectUri: string, code: string, verifier: string): Promise<string> {
  const r = await fetch('https://oauth2.googleapis.com/token', {
    method: 'POST', headers: { 'Content-Type': 'application/x-www-form-urlencoded' },
    body: new URLSearchParams({ client_id: c.clientId, client_secret: c.clientSecret, code, code_verifier: verifier, grant_type: 'authorization_code', redirect_uri: redirectUri }),
  });
  const j = await r.json().catch(() => ({}));
  if (!r.ok || !j.id_token) throw new Error(`Google rechazó el código: ${j.error_description || j.error || r.status}`);
  return j.id_token as string;
}
