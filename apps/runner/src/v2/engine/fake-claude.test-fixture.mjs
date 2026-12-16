// A stand-in for `claude -p` in the engine's integration test: reads which step it is from the prompt, writes the
// files that step must leave (the same JSON contracts the real prompts ask for) and prints a minimal stream-json.
import fs from 'node:fs';
import path from 'node:path';

const args = process.argv.slice(2);
const prompt = args[args.indexOf('-p') + 1] || '';
const say = (o) => process.stdout.write(JSON.stringify(o) + '\n');
const write = (p, v) => { fs.mkdirSync(path.dirname(p), { recursive: true }); fs.writeFileSync(p, typeof v === 'string' ? v : JSON.stringify(v, null, 2)); };
const outPath = (/([A-Za-z]:\/[^\n]*?\/out\/[\w-]+\.json)/.exec(prompt) || [])[1];
const runDir = outPath ? outPath.replace(/\/out\/[\w-]+\.json$/, '') : null;

say({ type: 'system', subtype: 'init', session_id: 'fake-session', apiKeySource: 'none' });
say({ type: 'assistant', message: { content: [{ type: 'tool_use', name: 'Read', input: { file_path: 'x/plan.md' } }] } });

if (/^Paso ENRICH/.test(prompt)) {
  write(`${runDir}/enrich.md`, '# Enrich\n\nToca src/app.js.');
  write(`${runDir}/ticket.json`, { key: 'SED-9', parentKey: null, siblings: [], type: 'Historia', summary: 'Mostrar la versión dos', repo: 'demo', route: 'completa' });
  write(outPath, { status: 'ok' });
} else if (/^Paso PLAN/.test(prompt)) {
  write(`${runDir}/plan.md`, '# Plan\n\nCambiar el texto de la app a v2.');
  write(`${runDir}/criterios.json`, [{ id: 'C-1', titulo: 'La app dice v2', tipo: 'comando', comando: 'node check.mjs', esperado: 'sale 0', bugSi: 'dice v1' }]);
  write(`${runDir}/subtareas.json`, [{ id: '1', title: 'Escribir la app', files: ['src/app.js'], detail: 'Escribe el texto.' }]);
  write(outPath, { status: 'ok', scopeChange: false });
} else if (/^Paso IMPLEMENT/.test(prompt)) {
  // First pass gets it wrong on purpose; the correction subtask (from QA) gets it right.
  write(path.join(process.cwd(), 'src', 'app.js'), /Corregir/.test(prompt) ? "export const text = 'v2';\n" : "export const text = 'v1';\n");
  write(outPath, { status: 'ok', summary: 'texto de la app' });
} else if (/^Paso INTEGRADOR/.test(prompt)) {
  write(outPath, { status: 'ok', summary: 'nada que reparar' });
} else if (/^Paso CODE-REVIEW/.test(prompt)) {
  write(outPath, { findings: [] });
} else if (/^Paso RELEASE/.test(prompt)) {
  write(`${runDir}/pr.json`, { title: '[SED-9]: Show version two', description: '## Summary\nv2' });
  write(outPath, { status: 'ok' });
}
say({ type: 'result', subtype: 'success', is_error: false, num_turns: 1, total_cost_usd: 0, result: 'ok' });
