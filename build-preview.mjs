// Builds dashboard/preview/index.html: one self-contained file (mock data, animated) from dashboard/public/.
//   node dashboard/build-preview.mjs
import fs from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';

const HERE = path.dirname(fileURLToPath(import.meta.url));
const pub = (f) => fs.readFileSync(path.join(HERE, 'public', f), 'utf8');

let html = pub('index.html');
html = html.replace('<link rel="stylesheet" href="styles.css">', () => `<style>\n${pub('styles.css')}</style>`);
for (const f of ['office.js', 'mock.js', 'console.js', 'app.js']) {
  html = html.replace(`<script src="${f}"></script>`, () => `<script>\n${pub(f)}</script>`);
}
html = html.replace('<script>\n/* Adrian', () => '<script>window.OFFICE_MODE = "mock";</script>\n<script>\n/* Adrian');
// The artifact host supplies its own document skeleton.
html = html
  .replace(/<!doctype html>\s*/i, '')
  .replace(/<html[^>]*>\s*/i, '').replace(/<\/html>\s*/i, '')
  .replace(/<head>\s*/i, '').replace(/<\/head>\s*/i, '')
  .replace(/<meta charset="utf-8">\s*/i, '').replace(/<meta name="viewport"[^>]*>\s*/i, '')
  .replace(/<body>\s*/i, '').replace(/<\/body>\s*/i, '');
html = html.replace('<title>', '<title>').trimStart();
// <title> first so it is within the first 8 KB.
const title = /<title>.*?<\/title>\s*/.exec(html)[0];
html = title + html.replace(title, '');

fs.mkdirSync(path.join(HERE, 'preview'), { recursive: true });
fs.writeFileSync(path.join(HERE, 'preview', 'index.html'), html);
console.log('preview/index.html', (html.length / 1024).toFixed(1), 'KB');
