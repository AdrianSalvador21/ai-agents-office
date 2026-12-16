import { test } from 'node:test';
import assert from 'node:assert/strict';
import crypto from 'node:crypto';
import { chunk, fromFields, toFields } from './firestore.ts';
import { authUrl, newPkce } from './oauth.ts';
import { docId, readTeamConfig } from './sync.ts';

test('los valores de Firestore van y vuelven sin perder tipos', () => {
  const o = { a: 'texto', n: 3, f: 0.25, b: true, z: null, ts: '2026-12-16T09:51:00.000Z', list: [1, 'dos', { tres: 3 }], m: { x: 'y' } };
  const f = toFields(o) as Record<string, any>;
  assert.deepEqual(f.ts, { timestampValue: '2026-12-16T09:51:00.000Z' });
  assert.deepEqual(f.n, { integerValue: '3' });
  assert.deepEqual(fromFields(f), o);
});

test('chunk reparte los mensajes para que cada documento quede bajo el límite', () => {
  const msgs = Array.from({ length: 50 }, (_, i) => ({ role: 'assistant', text: 'x'.repeat(30_000), ts: String(i) }));
  const pieces = chunk(msgs, 200_000);
  assert.ok(pieces.length >= 8);
  assert.equal(pieces.flat().length, 50);
  for (const p of pieces) assert.ok(Buffer.byteLength(JSON.stringify(p)) < 200_000);
  assert.deepEqual(chunk([]), []);
});

test('OAuth de escritorio con PKCE: el reto es el sha256 del verificador', () => {
  const p = newPkce();
  const expect = crypto.createHash('sha256').update(p.verifier).digest('base64').replace(/\+/g, '-').replace(/\//g, '_').replace(/=+$/, '');
  assert.equal(p.challenge, expect);
  const u = new URL(authUrl({ clientId: 'cid', clientSecret: 's' }, 'http://127.0.0.1:4173/api/v2/team/callback', p));
  assert.equal(u.searchParams.get('code_challenge_method'), 'S256');
  assert.equal(u.searchParams.get('scope'), 'openid email');
  assert.equal(u.searchParams.get('redirect_uri'), 'http://127.0.0.1:4173/api/v2/team/callback');
  assert.equal(u.searchParams.get('state'), p.state);
});

test('la sección team de la configuración y el id de cada persona', () => {
  assert.equal(readTeamConfig({}), null);
  assert.equal(readTeamConfig({ team: { firebase: { apiKey: 'k' }, oauth: {} } }), null);
  const c = readTeamConfig({ team: { firebase: { apiKey: 'AIzaXXX', projectId: 'agent-office' }, oauth: { clientId: 'id.apps', clientSecret: 'GOCSPX' } } });
  assert.equal(c!.firebase.projectId, 'agent-office');
  assert.equal(docId('Ana.Perez@Gmail.com'), 'ana_perez_gmail_com');
});
