// Where the Stratis data lives on this machine: the workspace (features/, scripts/triage, _autoimpl/) and the local
// folders the triage and AutoImpl pipelines write under %LOCALAPPDATA%.
import fs from 'node:fs';
import path from 'node:path';
import { OFFICE_ROOT, OFFICE_STATE_DIR, resolveWorkspace } from '@office/runner/config';
import { LOCAL } from '@office/runner/util';

// Stratis workspace, in this order: STRATIS_WORKSPACE, office.config.json → businesses.stratis.workspace, a sibling
// folder named stratis-workspace, the parent folder. The first one that has scripts/triage wins.
export const STRATIS_WORKSPACE = resolveWorkspace('stratis', {
  envVar: 'STRATIS_WORKSPACE',
  sibling: 'stratis-workspace',
  looksLike: (dir) => fs.existsSync(path.join(dir, 'scripts', 'triage')),
});
if (!STRATIS_WORKSPACE) {
  console.warn('Aviso: no encontré el workspace de Stratis. Define STRATIS_WORKSPACE o businesses.stratis.workspace en office.config.json.');
}
// Paths below fall back to the office folder so the server still starts (with empty Stratis data) when it is missing.
export const ROOT = STRATIS_WORKSPACE || OFFICE_ROOT;

export { LOCAL, OFFICE_STATE_DIR as OFFICE_DIR };
export const TRIAGE_DIR = path.join(LOCAL, 'stratis-triage');
export const TRIAGE_RUNS = path.join(TRIAGE_DIR, 'runs');
export const AUTOIMPL_DIR = path.join(LOCAL, 'stratis-autoimpl');
export const AUTOIMPL_RUNS = path.join(AUTOIMPL_DIR, 'runs');
export const FEATURES = path.join(ROOT, 'features');
export const AUTOIMPL_WT = path.join(ROOT, '_autoimpl');
export const POLL_SCRIPT = path.join(ROOT, 'scripts', 'triage', 'Invoke-TriagePoll.ps1');
export const REGISTER_SCRIPT = path.join(ROOT, 'scripts', 'triage', 'Register-TriageTask.ps1');
