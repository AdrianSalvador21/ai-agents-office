// Where the office and each business live on this machine. The office itself never assumes it is inside a
// business's workspace: every business resolves its own folder with resolveWorkspace().
import fs from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import { LOCAL } from './util.ts';

/** The repo root (apps/runner/src -> ../../..). office.config.json lives here. */
export const OFFICE_ROOT = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '..', '..', '..');
/** Local state of the office (console threads, hook events, library, Mi día). Name kept for existing data. */
export const OFFICE_STATE_DIR = path.join(LOCAL, 'stratis-office');

interface OfficeConfig { businesses?: Record<string, { workspace?: string } | undefined> }
export function readConfig(): OfficeConfig {
  try { return JSON.parse(fs.readFileSync(path.join(OFFICE_ROOT, 'office.config.json'), 'utf8').replace(/^﻿/, '')); } catch { return {}; }
}

export interface WorkspaceRule {
  /** Environment variable that wins over everything (e.g. STRATIS_WORKSPACE). */
  envVar: string;
  /** Name of a sibling folder of the office repo (e.g. stratis-workspace). */
  sibling: string;
  /** The first candidate that passes this check wins. */
  looksLike: (dir: string) => boolean;
}
/**
 * A business's workspace, in this order: the environment variable, office.config.json →
 * businesses.<id>.workspace, a sibling folder, the parent folder (old layout: <workspace>/dashboard).
 */
export function resolveWorkspace(id: string, rule: WorkspaceRule): string | null {
  const cfg = readConfig();
  const candidates = [
    process.env[rule.envVar],
    cfg.businesses && cfg.businesses[id] && cfg.businesses[id]!.workspace,
    path.resolve(OFFICE_ROOT, '..', rule.sibling),
    path.resolve(OFFICE_ROOT, '..'),
  ].filter((p): p is string => !!p).map((p) => path.resolve(p));
  return candidates.find((dir) => !!dir && rule.looksLike(dir)) || null;
}
