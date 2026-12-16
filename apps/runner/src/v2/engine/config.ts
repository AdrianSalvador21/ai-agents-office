// Flow configuration (model, effort and turns per step and route; the automation switch, hours and threshold),
// kept in a JSON file next to the store. Unknown or invalid values fall back to the defaults.
import fs from 'node:fs';
import type { Effort, FlowConfig, ModelId, RouteId, StepConfig, StepId } from '@office/core';
import { ROUTES } from '@office/core';

const S = (model: ModelId, effort: Effort, maxTurns: number): StepConfig => ({ model, effort, maxTurns });

export const DEFAULT_CONFIG: FlowConfig = {
  routes: {
    completa: {
      enrich: S('sonnet', 'medium', 60), plan: S('opus', 'high', 60), implement: S('sonnet', 'high', 80),
      integrador: S('sonnet', 'high', 60), 'code-review': S('opus', 'high', 40), qa: S('sonnet', 'medium', 40), release: S('haiku', 'low', 20),
    },
    rapida: {
      enrich: S('sonnet', 'low', 40), critico: S('sonnet', 'medium', 40), implement: S('sonnet', 'high', 60),
      integrador: S('sonnet', 'medium', 40), 'code-review': S('opus', 'medium', 30), release: S('haiku', 'low', 20),
    },
  },
  automation: { enabled: false, startHour: 8, endHour: 18, usageThreshold: 0.8, useApiKey: false },
};

const MODELS: ModelId[] = ['haiku', 'sonnet', 'opus'];
const EFFORTS: Effort[] = ['low', 'medium', 'high', 'xhigh', 'max'];

/** Merges a stored (or posted) config over the defaults, keeping only valid values. */
export function normalize(input: unknown): FlowConfig {
  const src = (input && typeof input === 'object' ? input : {}) as Partial<FlowConfig>;
  const out: FlowConfig = JSON.parse(JSON.stringify(DEFAULT_CONFIG));
  for (const route of Object.keys(ROUTES) as RouteId[]) {
    for (const step of ROUTES[route] as StepId[]) {
      const v = src.routes && src.routes[route] && (src.routes[route] as Record<string, Partial<StepConfig>>)[step];
      if (!v) continue;
      const cur = out.routes[route][step]!;
      if (MODELS.includes(v.model as ModelId)) cur.model = v.model as ModelId;
      if (EFFORTS.includes(v.effort as Effort)) cur.effort = v.effort as Effort;
      if (Number.isInteger(v.maxTurns) && (v.maxTurns as number) >= 5 && (v.maxTurns as number) <= 200) cur.maxTurns = v.maxTurns as number;
    }
  }
  const a = (src.automation || {}) as Partial<FlowConfig['automation']>;
  if (typeof a.enabled === 'boolean') out.automation.enabled = a.enabled;
  if (Number.isInteger(a.startHour) && a.startHour! >= 0 && a.startHour! <= 23) out.automation.startHour = a.startHour!;
  if (Number.isInteger(a.endHour) && a.endHour! >= 1 && a.endHour! <= 24 && a.endHour! > out.automation.startHour) out.automation.endHour = a.endHour!;
  if (typeof a.usageThreshold === 'number' && a.usageThreshold >= 0.3 && a.usageThreshold <= 1) out.automation.usageThreshold = a.usageThreshold;
  if (typeof a.useApiKey === 'boolean') out.automation.useApiKey = a.useApiKey;
  return out;
}

export function loadConfig(file: string): FlowConfig {
  try { return normalize(JSON.parse(fs.readFileSync(file, 'utf8'))); } catch { return normalize(null); }
}
export function saveConfig(file: string, c: FlowConfig): FlowConfig {
  const n = normalize(c);
  fs.writeFileSync(file, JSON.stringify(n, null, 2));
  return n;
}

/** Inside the automation's hours: weekdays, [startHour, endHour). */
export function inHours(c: FlowConfig, d = new Date()): boolean {
  const day = d.getDay();
  return day >= 1 && day <= 5 && d.getHours() >= c.automation.startHour && d.getHours() < c.automation.endHour;
}
