// The security gate on a change, pure: files it may not touch, files outside the allowed tree, forbidden patterns
// in added lines and URLs to hosts the repo does not already use. Same rules as the AutoImpl script.
export interface GateRules { forbiddenPaths: RegExp; allowedPaths: RegExp; forbiddenAdded: RegExp[] }

export function checkChange(rules: GateRules, files: string[], added: string[], knownHost: (host: string) => boolean): string[] {
  const problems: string[] = [];
  for (const f of files) {
    if (rules.forbiddenPaths.test(f)) problems.push(`archivo prohibido: ${f}`);
    else if (!rules.allowedPaths.test(f)) problems.push(`fuera de la carpeta permitida: ${f}`);
  }
  for (const re of rules.forbiddenAdded) {
    const hit = added.find((l) => re.test(l));
    if (hit) problems.push(`patrón prohibido (${re.source}): ${hit.trim().slice(0, 100)}`);
  }
  for (const l of added) {
    for (const m of l.matchAll(/https?:\/\/[^\s'"`)]+/g)) {
      let host = '';
      try { host = new URL(m[0]).host; } catch { continue; }
      if (host && !knownHost(host)) problems.push(`URL nueva: ${m[0]}`);
    }
  }
  return [...new Set(problems)];
}

/** Added lines of a unified diff (without the +++ headers). */
export const addedLines = (diff: string): string[] =>
  diff.split('\n').filter((l) => l.startsWith('+') && !l.startsWith('+++')).map((l) => l.slice(1));
