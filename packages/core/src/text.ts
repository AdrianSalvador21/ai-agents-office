// Pure text helpers shared by the runner (console, v2 sessions, the importer) and the web app.

const clean = (s: unknown): string => String(s || '')
  .replace(/https?:\/\/\S+/g, '[enlace]')
  .replace(/[\w.+-]+@[\w-]+\.[\w.]+/g, '[correo]')
  .replace(/[A-Za-z]:\\[^\s'"]*/g, '[ruta]')
  .replace(/[^\w .\-/:#*[\]]/g, '')
  .slice(0, 40);
const base = (p: unknown) => clean(String(p || '').split(/[\\/]/).pop());

/** Compact, sanitized description of a tool call: never the raw input. */
export function toolChip(name: string, input: any): { label: string; target: string } {
  input = input || {};
  if (name === 'Read') return { label: 'Leyendo', target: base(input.file_path) };
  if (name === 'Glob') return { label: 'Buscando archivos', target: clean(input.pattern) };
  if (name === 'Grep') return { label: 'Buscando en el código', target: '' };
  if (name === 'Write') return { label: 'Escribiendo', target: base(input.file_path) };
  if (name === 'Edit' || name === 'MultiEdit') return { label: 'Editando', target: base(input.file_path) };
  if (name === 'Bash' || name === 'PowerShell') {
    const words = String(input.command || '').trim().split(/\s+/);
    const first = clean(words[0]); const second = /^[a-z][\w-]{0,20}$/.test(words[1] || '') ? ' ' + words[1] : '';
    return { label: 'Comando', target: first + second };
  }
  if (name === 'Agent' || name === 'Task') return { label: 'Subagente', target: clean(input.subagent_type || 'general-purpose') };
  if (name === 'Skill') return { label: 'Skill', target: clean(input.skill) };
  if (name === 'ToolSearch') return { label: 'Cargando herramientas', target: '' };
  if (name === 'TodoWrite') return { label: 'Actualizando la lista de pasos', target: '' };
  if (name.startsWith('mcp__atlassian__')) { const op = name.slice(16); return { label: /confluence/i.test(op) ? 'Confluence' : 'Jira', target: clean(op) }; }
  if (name.startsWith('mcp__')) { const parts = name.split('__'); return { label: clean(parts[1] || 'MCP'), target: clean(parts.slice(2).join(' ')) }; }
  return { label: clean(name), target: '' };
}

/** Does the text end with numbered options or a question? */
export function asksUser(text: string): boolean {
  const t = String(text || '').trim();
  if (!t) return false;
  const tail = t.split(/\r?\n/).filter((l) => l.trim()).slice(-8);
  return tail.filter((l) => /^\s*\d+[.)]\s+\S/.test(l)).length >= 2 || /\?\s*\**\s*$/.test(t);
}

export interface Opt { n: number; label: string; send: string; rec: boolean }
/** Numbered options in a message, grouped per question (only groups of 2+ options). */
export function parseOptions(text: string): { question: string; options: Opt[] }[] {
  const lines = String(text || '').replace(/\r/g, '').split('\n');
  const groups: { question: string; options: Opt[] }[] = [];
  let cur: { question: string; options: Opt[] } | null = null; let lastQ = '';
  for (const raw of lines) {
    const m = /^\s*(?:[-*]\s*)?\**\s*(\d+)[.)]\**\s+(.+?)\s*$/.exec(raw);
    if (m) {
      const n = Number(m[1]); const label = m[2].replace(/\*\*|`/g, '').trim();
      if (!cur || n === 1 || n !== cur.options.length + 1) { cur = { question: lastQ, options: [] }; groups.push(cur); }
      const rec = /\((recomendad[oa]|recommended)\)/i.test(label);
      cur.options.push({ n, label, send: label.replace(/\s*\((recomendad[oa]|recommended)\)\s*/ig, ' ').replace(/\s+/g, ' ').trim(), rec });
    } else if (raw.trim()) { lastQ = raw.replace(/[*#>_`]/g, '').trim(); if (!/^\s{2,}/.test(raw)) cur = null; }
  }
  return groups.filter((gr) => gr.options.length >= 2);
}

/** Jira keys mentioned in a text, in order, without repeats. */
export function keysIn(text: string): string[] {
  return [...new Set(String(text || '').match(/\b(?:SED|SSM|SSU)-\d+\b/g) || [])];
}
