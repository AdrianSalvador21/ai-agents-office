// What each step asks Claude to do, pure. Every step writes its result as JSON in <run>/out/<step>.json (the engine
// never parses prose) and only writes inside the run folder, except implement and repair, which edit the worktree.
import type { Finding, Subtask } from '@office/core';

export interface StepContext {
  key: string;
  parentKey: string | null;
  /** Run folder, absolute. */
  runDir: string;
  repos: Record<string, string>;
  investigator: string | null;
  /** Text a person added (an answer, a comment on the plan). */
  feedback?: string | null;
}

const out = (c: StepContext, name: string) => `${c.runDir}/out/${name}.json`.replace(/\\/g, '/');
const f = (c: StepContext, name: string) => `${c.runDir}/${name}`.replace(/\\/g, '/');
const feedback = (c: StepContext) => (c.feedback ? `\n\nIndicación de la persona (tiene prioridad):\n${c.feedback}\n` : '');
/** How a step asks: the question alone, and the choices apart so the page shows them as buttons. */
const NEEDS = '{"status":"needs_input","question":"la pregunta, sin las opciones","options":["opción corta 1 (Recomendado)","opción corta 2"]}';
const RULES = 'Responde en español. Solo escribes dentro de la carpeta de la corrida; no cambias código, Jira ni nada fuera de ella. Si una duda bloquea el trabajo, no inventes: déjala como pregunta.';

export function enrichPrompt(c: StepContext): string {
  const repos = Object.entries(c.repos).map(([slug, folder]) => `${slug} (repositories/${folder})`).join(', ');
  return `Paso ENRICH del ticket ${c.key}. Investiga para que el siguiente paso pueda planear sin volver a buscar.
1. Lee ${c.key} en Jira (getJiraIssue): descripción, criterios de aceptación, comentarios (incluido el del triage si existe) y su ticket padre. Si es subtarea, lee también la historia principal y sus demás subtareas para no pisar trabajo.
2. Decide qué frontend toca: ${repos}, o "ninguno".
3. Busca en ese repo la funcionalidad afectada y revisa context/ y features/ (specs relacionados) del workspace.${c.investigator ? ` Puedes delegar la lectura pesada al subagente ${c.investigator}.` : ''}
4. Escribe ${f(c, 'enrich.md')} con las secciones: Resumen, Criterios del ticket, Repo y archivos (rutas reales), Specs y contexto relacionados, Dudas abiertas.
5. Escribe ${f(c, 'ticket.json')}: {"key","parentKey","siblings":[claves],"type","summary","repo": slug o null,"route": "rapida" si es un Error de un solo repo, hasta 3 archivos y sin cambios de API, si no "completa"}.
6. Escribe ${out(c, 'enrich')}: {"status":"ok"} o, si una duda bloquea, ${NEEDS}.
${RULES}${feedback(c)}`;
}

const PLAN_FILES = (c: StepContext) => `- ${f(c, 'plan.md')}: objetivo, comportamiento a conservar, diseño técnico y riesgos.
- ${f(c, 'criterios.json')}: lista de {"id":"C-1","titulo","tipo": "test"|"comando"|"api"|"navegador"|"manual","comando","esperado","bugSi"}. Los de tipo test/comando corren desde la raíz del repo y solo pueden ser "npm test -- <patrón> --watchAll=false", "npm run <script>", "npx jest <patrón>" o "node <script>.mjs"; lo demás es navegador o manual.
- ${f(c, 'subtareas.json')}: lista de {"id":"1","title","files":[rutas bajo src/],"detail"}; una por línea del diseño técnico, cada una con sus archivos, sin que dos subtareas toquen el mismo archivo si se puede.`;

export function planPrompt(c: StepContext): string {
  return `Paso PLAN del ticket ${c.key}. Lee ${f(c, 'enrich.md')} y ${f(c, 'ticket.json')} (no vuelvas a investigar lo que ya está ahí) y escribe:
${PLAN_FILES(c)}
- ${out(c, 'plan')}: {"status":"ok","scopeChange": true si el plan toca otro repo, una API o más de lo que pide el ticket} o, si una duda bloquea, ${NEEDS}.
${RULES}${feedback(c)}`;
}

export function criticPrompt(c: StepContext): string {
  return `Paso CRÍTICO (ruta rápida) del ticket ${c.key}. Lee ${f(c, 'enrich.md')} y escribe un plan corto:
${PLAN_FILES(c)}
Después revísalo como un crítico: ¿cabe en hasta 3 archivos, un solo repo y sin cambios de API? Escribe ${out(c, 'critico')}: {"status":"ok"} si cabe, o {"status":"to_completa","reason":"…"} si no.
${RULES}${feedback(c)}`;
}

export function implementPrompt(c: StepContext, s: Subtask, done: Subtask[]): string {
  const prev = done.length ? `\nYa hechas (no las rehagas): ${done.map((d) => `${d.id}. ${d.title}`).join('; ')}.` : '';
  return `Paso IMPLEMENT del ticket ${c.key}, subtarea ${s.id}: ${s.title}.
Estás en el repo (worktree de la rama del ticket). Lee el plan en ${f(c, 'plan.md')} y los criterios en ${f(c, 'criterios.json')}.
Detalle: ${s.detail}
Archivos previstos: ${s.files.join(', ') || '(los decides tú, solo bajo src/)'}.${prev}
Haz solo esta subtarea, siguiendo el estilo del código vecino. Agrega o ajusta las pruebas que la cubren. No toques package.json, lockfiles, .env ni configuración.
Al terminar escribe ${out(c, `implement-${s.id}`)}: {"status":"ok","summary":"qué cambiaste en una frase"} o {"status":"blocked","reason":"…"}.
Responde en español.${feedback(c)}`;
}

export function repairPrompt(c: StepContext, failure: string, what: 'tests' | 'build' | 'lint'): string {
  return `Paso INTEGRADOR del ticket ${c.key}: ${what === 'tests' ? 'las pruebas fallan' : what === 'build' ? 'el build falla' : 'el lint falla'} después de juntar las subtareas.
Salida (recortada):
\`\`\`
${failure.slice(0, 12000)}
\`\`\`
Corrige la causa en el código de src/ (no desactives pruebas ni cambies configuración). Escribe ${out(c, 'integrador')}: {"status":"ok","summary":"…"} o {"status":"blocked","reason":"…"}.
Responde en español.`;
}

export function reviewPrompt(c: StepContext, reviewer: 'seguridad' | 'calidad'): string {
  const focus = reviewer === 'seguridad'
    ? 'seguridad: datos del usuario pintados sin escapar, permisos y roles, secretos, llamadas nuevas a la red, datos sensibles en logs o en el almacenamiento del navegador'
    : 'calidad: lógica que no cumple el plan o los criterios, duplicación, casos borde sin cubrir, pruebas que no prueban lo que dicen, estilo distinto al del código vecino';
  return `Paso CODE-REVIEW (${reviewer}) del ticket ${c.key}. Revisas, no corriges: no edites ningún archivo del repo.
Lee el diff en ${f(c, 'diff.patch')}, el plan en ${f(c, 'plan.md')} y los criterios en ${f(c, 'criterios.json')}; abre los archivos del repo que necesites.
Enfócate en ${focus}.
Escribe ${out(c, `review-${reviewer}`)}: {"findings":[{"severity":"alta"|"media"|"baja","file":"ruta","line":número o null,"title":"una línea","detail":"por qué importa y qué harías"}]}. Máximo 5, de mayor a menor severidad; si no hay nada importante, una lista vacía. Nada de estilo menor.
Responde en español.`;
}

export function releasePrompt(c: StepContext): string {
  return `Paso RELEASE del ticket ${c.key}. Con ${f(c, 'plan.md')}, ${f(c, 'ledger.md')}, ${f(c, 'qa.json')} y ${f(c, 'findings.json')} escribe ${f(c, 'pr.json')}: {"title":"[${c.key}]: … (en inglés, imperativo)","description":"markdown en inglés: Summary, Changes, Test plan con los criterios y su resultado, Related (ticket y spec)"}.
Después escribe ${out(c, 'release')}: {"status":"ok"}.
Solo escribes en la carpeta de la corrida.`;
}

/** A finding or a failed criterion as a correction subtask for a different agent (the reviewer never fixes). */
export function correctionFrom(id: string, f: { title: string; detail: string; file?: string | null }): Subtask {
  return { id, title: `Corregir: ${f.title}`, files: f.file ? [f.file] : [], detail: f.detail, status: 'pendiente', kind: 'correccion' };
}

/** Findings that send the work back (in an automatic run; a person decides in a manual one). */
export const blocking = (fs: Finding[]): Finding[] => fs.filter((x) => x.severity === 'alta' || x.severity === 'media');
