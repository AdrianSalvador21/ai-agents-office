// Stratis conversations: which character runs which skill (or persona), the start-form hint and, in plain words,
// what each one will do. The runner keeps its own allowlist; this is what the web app shows.
export interface ConsoleSkillDef { skill: string; persona?: boolean; hint: string }

export const SKILLS: Record<string, ConsoleSkillDef> = {
  planner: { skill: 'karen', persona: true, hint: 'Ej.: prepárame la reunión de las 12:15 · ¿cómo organizo mi día?' },
  sprint: { skill: 'stratis-sprint', hint: '[SED-NNNN, opcional]' },
  specwriter: { skill: 'stratis-spec', hint: 'descripción corta del cambio o SED-NNNN' },
  taskwriter: { skill: 'stratis-generate-task', hint: '[opcional: descripción corta]' },
  implementer: { skill: 'stratis-spec-impl', hint: '<SED-NNNN | disciplina/KEY-slug>' },
  ecosystem: { skill: 'stratis-ecosystem-impact', hint: 'descripción, ruta, tabla o worker' },
  qamatrix: { skill: 'stratis-qa-matrix', hint: 'SED-NNNN [--update]' },
  qaauto: { skill: 'stratis-qa-automate', hint: 'ruta de la matriz o del módulo' },
  hours: { skill: 'stratis-log-hours', hint: '[SED-NNNN] [duración] ["descripción"]' },
  triage: { skill: 'stratis-triage', hint: 'SED-NNNN' },
};

export const DETAILS: Record<string, string> = {
  planner: 'Lee tu agenda de Outlook, lo que trabajaste y el sprint. Si le pides preparar una reunión, lee su invitación y, si hace falta, investiga en Jira, Confluence o Figma. Solo lee: no cambia nada.',
  sprint: 'Lista tus tickets abiertos del sprint (o toma el que le digas) y te lleva a escribir su plan con Sofía.',
  specwriter: 'Lee el ticket, el código y las reglas del equipo; te pregunta solo lo que no pudo deducir y guarda el plan para que Leo lo programe. No cambia código ni Jira sin preguntarte.',
  taskwriter: 'Investiga lo que le cuentes y redacta un ticket para Jira. Te lo muestra antes de crearlo.',
  implementer: 'Programa un plan aprobado paso a paso, te muestra cada cambio y prepara el PR. No sube nada sin tu confirmación.',
  ecosystem: 'Revisa qué repositorios y sistemas toca un cambio y qué se podría romper. Solo lee.',
  qamatrix: 'Diseña la matriz de pruebas de una historia para Xray, en el repo de QA.',
  qaauto: 'Automatiza los casos de una matriz de pruebas y corre el reporte.',
  hours: 'Registra horas en Jira (Tempo las toma). Tú das la duración; te muestra el registro antes de guardarlo.',
  triage: 'Investiga un ticket ahora mismo (sin esperar su ronda) y deja el análisis y las dudas en Jira.',
};

/** Console order (the character list). */
export const ORDER = ['planner', 'sprint', 'specwriter', 'taskwriter', 'implementer', 'ecosystem', 'qamatrix', 'qaauto', 'hours', 'triage'];
/** Equipo → "Les pides algo" order. */
export const ASK_ORDER = ['planner', 'sprint', 'specwriter', 'implementer', 'taskwriter', 'ecosystem', 'triage', 'hours', 'qamatrix', 'qaauto'];
