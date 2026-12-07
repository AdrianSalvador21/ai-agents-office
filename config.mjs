// Where each business lives on this machine. The office itself never assumes it is inside a workspace.
//
// Stratis workspace, in this order:
//   1. STRATIS_WORKSPACE environment variable
//   2. office.config.json → businesses.stratis.workspace   (local file, not in git; see office.config.example.json)
//   3. a sibling folder named stratis-workspace             (…/projects/ai-agents-office + …/projects/stratis-workspace)
//   4. the parent folder                                     (the old layout: stratis-workspace/dashboard)
// The first one that looks like the workspace (has scripts/triage) wins.
import fs from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';

export const OFFICE_ROOT = path.dirname(fileURLToPath(import.meta.url));

function readConfig() {
  try { return JSON.parse(fs.readFileSync(path.join(OFFICE_ROOT, 'office.config.json'), 'utf8').replace(/^﻿/, '')); } catch { return {}; }
}
const looksLikeWorkspace = (dir) => !!dir && fs.existsSync(path.join(dir, 'scripts', 'triage'));

function resolveStratis() {
  const cfg = readConfig();
  const candidates = [
    process.env.STRATIS_WORKSPACE,
    cfg.businesses && cfg.businesses.stratis && cfg.businesses.stratis.workspace,
    path.resolve(OFFICE_ROOT, '..', 'stratis-workspace'),
    path.resolve(OFFICE_ROOT, '..'),
  ].filter(Boolean).map((p) => path.resolve(p));
  return candidates.find(looksLikeWorkspace) || null;
}

export const STRATIS_WORKSPACE = resolveStratis();
if (!STRATIS_WORKSPACE) {
  console.warn('Aviso: no encontré el workspace de Stratis. Define STRATIS_WORKSPACE o businesses.stratis.workspace en office.config.json.');
}
// Paths below fall back to the office folder so the server still starts (with empty Stratis data) when it is missing.
export const STRATIS_ROOT = STRATIS_WORKSPACE || OFFICE_ROOT;
