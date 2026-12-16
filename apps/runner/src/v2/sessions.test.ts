import { test } from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import type { SessionInfo } from '@office/core';
import { parseOptions } from '@office/core';
import { distill, importSessions, modeOf, projectDirs } from './importer.ts';
import { firstTurn, READ_ONLY, toolsFor, validText } from './sessions.ts';
import { SqliteStore } from './store.ts';

const skillTools = (skill: string) => [`Skill(${skill})`, 'Read'];
const J = (o: unknown) => JSON.stringify(o);

// Lines shaped like Claude Code 2.1.281 transcripts (F0), trimmed to the fields the importer reads.
const TRANSCRIPT = [
  J({ type: 'mode', sessionId: 's1' }),
  J({ type: 'user', entrypoint: 'cli', cwd: 'C:\\ws', gitBranch: 'feature/SED-1664-baja', timestamp: '2026-12-14T16:00:00Z',
    message: { role: 'user', content: '<command-message>stratis-spec</command-message>\n<command-name>/stratis-spec</command-name>\n<command-args>SED-1664 baja de extalentos</command-args>' } }),
  J({ type: 'assistant', timestamp: '2026-12-14T16:00:05Z', message: { content: [
    { type: 'text', text: 'Reviso el ticket.' },
    { type: 'tool_use', name: 'Read', input: { file_path: 'C:\\ws\\features\\spec.md' } },
    { type: 'tool_use', name: 'Bash', input: { command: 'git status --porcelain' } },
  ] } }),
  J({ type: 'user', timestamp: '2026-12-14T16:00:06Z', message: { content: [{ type: 'tool_result', content: 'SECRETO DEL ARCHIVO' }] } }),
  J({ type: 'user', isMeta: true, timestamp: '2026-12-14T16:00:07Z', message: { content: 'Caveat: meta' } }),
  J({ type: 'user', timestamp: '2026-12-14T16:00:08Z', message: { content: '<command-name>/clear</command-name><command-args></command-args>' } }),
  'esto no es json',
  J({ type: 'assistant', isSidechain: true, message: { content: [{ type: 'text', text: 'subagente interno' }] } }),
  J({ type: 'ai-title', aiTitle: 'Spec de baja de extalentos' }),
  J({ type: 'user', timestamp: '2026-12-14T16:10:00Z', message: { content: 'Usa la escala MCER' } }),
  J({ type: 'frame-link', foo: 1 }),
];

test('distill guarda lo que se dijo y etiquetas de herramientas, nunca su contenido', () => {
  const d = distill(TRANSCRIPT, 's1')!;
  assert.equal(d.source, 'terminal');
  assert.equal(d.mode, 'spec');
  assert.equal(d.title, 'Spec de baja de extalentos');
  assert.equal(d.key, 'SED-1664');
  assert.equal(d.branch, 'feature/SED-1664-baja');
  assert.deepEqual(d.messages.map((m) => m.role), ['user', 'assistant', 'tool', 'tool', 'user']);
  assert.equal(d.messages[0].text, '/stratis-spec SED-1664 baja de extalentos');
  assert.equal(d.messages[2].text, 'Leyendo · spec.md');
  assert.equal(d.messages[3].text, 'Comando · git status');
  const all = d.messages.map((m) => m.text).join('\n');
  assert.doesNotMatch(all, /SECRETO|Caveat|subagente interno|\/clear/);
  assert.equal(d.createdAt, '2026-12-14T16:00:00Z');
  assert.equal(d.updatedAt, '2026-12-14T16:10:00Z');
});

test('distill: corridas headless y transcripts sin nada que decir', () => {
  const headless = distill([J({ type: 'user', entrypoint: 'sdk-cli', message: { content: 'hola' } })], 'x')!;
  assert.equal(headless.source, 'headless'); assert.equal(headless.title, 'hola'); assert.equal(headless.mode, 'pregunta');
  assert.equal(distill([J({ type: 'mode' }), J({ type: 'user', isMeta: true, message: { content: 'x' } })], 'y'), null);
  assert.equal(modeOf('/stratis-sprint SED-1'), 'ticket');
});

test('importSessions importa una vez, vuelve a leer solo si el archivo cambia y respeta las sesiones de la app', async () => {
  const tmp = fs.mkdtempSync(path.join(os.tmpdir(), 'ao-import-'));
  const ws = 'C:\\Users\\x\\stratis-workspace';
  const proj = path.join(tmp, ws.replace(/[^A-Za-z0-9]/g, '-'));
  fs.mkdirSync(proj);
  fs.mkdirSync(path.join(tmp, 'otro-proyecto'));
  fs.writeFileSync(path.join(proj, 's1.jsonl'), TRANSCRIPT.join('\n'));
  fs.writeFileSync(path.join(proj, 'app1.jsonl'), J({ type: 'user', entrypoint: 'sdk-cli', message: { content: 'de la app' } }));
  const store = new SqliteStore(':memory:');
  const appSession: SessionInfo = { id: 'a', claudeSessionId: 'app1', mode: 'idea', source: 'app', title: 'x', key: null, branch: null, cwd: '', status: 'idle', note: null, model: null, turns: 0, costUsd: 0, messages: 0, createdAt: '', updatedAt: '2026-12-15T00:00:00Z', resumable: true };
  store.saveSession(appSession);
  const dirs = projectDirs(ws, tmp);
  assert.deepEqual(dirs, [proj]);
  assert.equal(await importSessions(store, dirs), 1);
  assert.equal(await importSessions(store, dirs), 0); // sin cambios
  fs.appendFileSync(path.join(proj, 's1.jsonl'), '\n' + J({ type: 'user', timestamp: '2026-12-14T17:00:00Z', message: { content: 'otra cosa' } }));
  assert.equal(await importSessions(store, dirs), 1);
  const s = store.sessionByClaudeId('s1')!;
  assert.equal(s.source, 'terminal'); assert.equal(s.messages, 6);
  assert.equal(store.messagesOf(s.id).length, 6);
  assert.equal(store.getSession('a')!.title, 'x'); // la de la app no se tocó
  store.close();
});

test('el primer turno de cada modo elige prompt, herramientas, modelo y esfuerzo', () => {
  const t = firstTurn({ mode: 'ticket', text: 'SED-1840 revisa también el backend' }, skillTools);
  assert.equal(t.prompt, '/stratis-sprint SED-1840 revisa también el backend');
  assert.equal(t.key, 'SED-1840'); assert.equal(t.model, 'opus'); assert.equal(t.effort, 'high');
  assert.deepEqual(t.tools, ['Skill(stratis-sprint)', 'Read']);
  const nuevo = firstTurn({ mode: 'ticket', text: 'el filtro por sede trae vacantes cerradas' }, skillTools);
  assert.match(nuevo.prompt, /^\/stratis-generate-task /);
  const spec = firstTurn({ mode: 'spec', text: 'ocultar botón X', model: 'sonnet' }, skillTools);
  assert.equal(spec.prompt, '/stratis-spec ocultar botón X'); assert.equal(spec.model, 'sonnet');
  const idea = firstTurn({ mode: 'idea', text: 'avisar a RH de vacantes viejas' }, skillTools);
  assert.equal(idea.prompt, 'avisar a RH de vacantes viejas'); assert.deepEqual(idea.tools, READ_ONLY);
  assert.ok(!idea.tools.some((x) => /Edit|Write|Bash/.test(x)));
  assert.deepEqual(toolsFor('pregunta', skillTools), READ_ONLY);
});

test('validText rechaza vacío, demasiado largo y caracteres de control', () => {
  assert.equal(validText('  hola\nmundo '), 'hola\nmundo');
  assert.equal(validText(''), null);
  assert.equal(validText('x'.repeat(8001)), null);
  assert.equal(validText('a\u0000b'), null);
});

test('parseOptions convierte opciones numeradas en botones', () => {
  const g = parseOptions('¿Qué escala usamos?\n1. MCER (Recomendado)\n2. Básico, intermedio, avanzado');
  assert.equal(g.length, 1);
  assert.equal(g[0].question, '¿Qué escala usamos?');
  assert.deepEqual(g[0].options.map((o) => o.send), ['MCER', 'Básico, intermedio, avanzado']);
  assert.equal(g[0].options[0].rec, true);
});

test('parseOptions quita el formato de código de las opciones', () => {
  const g = parseOptions('¿Cuál reviso?\n1. `stratis-spec` — el spec\n2. **`stratis-sprint`** — el sprint');
  assert.deepEqual(g[0].options.map((o) => o.label), ['stratis-spec — el spec', 'stratis-sprint — el sprint']);
});

test('la rama del workspace no inventa la clave; la de un repo de app sí cuenta', () => {
  const line = (cwd: string) => J({ type: 'user', entrypoint: 'cli', cwd, gitBranch: 'feature/SED-1832-x', timestamp: '2026-12-14T16:00:00Z', message: { content: 'compara dos carpetas' } });
  assert.equal(distill([line('C:/Users/a/stratis-workspace')], 'w')!.key, null);
  assert.equal(distill([line('C:/Users/a/stratis-workspace/repositories/ES-Backoffice')], 'r')!.key, 'SED-1832');
});
