// Stratis for the v2 flow engine: the four web frontends (the same map and guardrails as the AutoImpl script,
// scripts/autoimpl/Invoke-AutoImpl.ps1 in the workspace), work from origin/qa, and the tickets assigned to the person.
import path from 'node:path';
import type { AssignedTicket, FlowBusiness } from '@office/runner/business';
import { STRATIS_WORKSPACE } from './paths.ts';
import { search } from './myday/lib.ts';

export const stratisFlow: FlowBusiness = {
  repos: {
    backoffice: 'ES-eStratis-FE-Backoffice-ReactJS',
    webjobboard: 'ES-WebJobBoard-FE-Candidates-ReactJS',
    customerview: 'ES-MyStratisBoard-FE-CustomerView-ReactJS',
    'rh-site': 'SIS-eStratis-FE-RH-Angular',
  },
  reposDir: path.join(STRATIS_WORKSPACE || '', 'repositories'),
  baseBranch: 'qa',
  yarn: ['customerview'],
  forbiddenPaths: /(^|\/)(package\.json|package-lock\.json|yarn\.lock|npm-shrinkwrap\.json|\.npmrc|\.yarnrc|angular\.json|karma\.conf[^/]*|tsconfig[^/]*\.json|\.env[^/]*|\.gitlab-ci\.yml|bitbucket-pipelines\.yml|buildspec[^/]*\.ya?ml|Dockerfile)$/,
  allowedPaths: /^src\//,
  forbiddenAdded: [
    /child_process/, /require\(\s*['"]fs['"]/, /from\s+['"]fs['"]/, /from\s+['"]node:/, /\beval\s*\(/, /new\s+Function\s*\(/,
    /process\.env/, /document\.cookie/, /XMLHttpRequest/, /navigator\.sendBeacon/, /WebSocket\s*\(/,
    /\bfetch\s*\(/, /\batob\s*\(/, /fromCharCode/,
    /localStorage\.setItem\([^)]*(token|auth|jwt)/, /(api[_-]?key|secret|password)\s*[:=]\s*['"][^'"]{6,}/i,
    /ATATT/, /AKIA[0-9A-Z]{16}/, /-----BEGIN [A-Z ]*PRIVATE KEY-----/,
  ],
  investigator: 'stratis-investigator',
  async assigned(): Promise<AssignedTicket[]> {
    const rows = await search(
      'project = SED AND assignee = currentUser() AND sprint in openSprints() AND statusCategory != Done ORDER BY rank ASC',
      'summary,status,issuetype,parent', 50,
    );
    return rows.map((r) => ({ key: r.key, summary: r.summary, type: r.type, parent: r.parent, status: r.status, labels: [] }));
  },
};
