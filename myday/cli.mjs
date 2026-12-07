// Compatibility shim: the \Stratis\Mi dia task registered before the TypeScript migration calls this file.
// Re-register it with businesses/stratis/src/runner/myday/Register-MyDayTask.ps1 to call the TypeScript CLI directly.
import { spawnSync } from 'node:child_process';
import path from 'node:path';
import { fileURLToPath } from 'node:url';

const root = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '..');
const tsx = path.join(root, 'node_modules', 'tsx', 'dist', 'cli.mjs');
const cli = path.join(root, 'businesses', 'stratis', 'src', 'runner', 'myday', 'cli.ts');
const r = spawnSync(process.execPath, [tsx, cli, ...process.argv.slice(2)], { stdio: 'inherit', cwd: root });
process.exit(r.status ?? 1);
