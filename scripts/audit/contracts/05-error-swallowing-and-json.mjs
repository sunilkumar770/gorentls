import fs from 'node:fs';
import { FRONTEND_SRC, walkFiles, relPath, lineNumberAt, finding } from './_utils.mjs';

export default async function scanErrorSwallowingAndJson() {
  const findings = [];
  for (const file of walkFiles(FRONTEND_SRC)) {
    const content = fs.readFileSync(file, 'utf8');
    const rel = relPath(file);

    // 1. Unguarded fetch response await res.json() without .catch(...) (skip NextRequest req.json() / request.json() inside route handlers)
    for (const m of content.matchAll(/await\s+(\w+)\.json\(\)\s*;/g)) {
      const rawVar = m[1];
      const varName = rawVar.toLowerCase();
      if (varName === 'req' || varName === 'request') continue;
      const preWindow = content.slice(Math.max(0, m.index - 800), m.index);
      if (new RegExp(`if\\s*\\(\\s*!?\\s*${rawVar}\\.ok\\b`).test(preWindow)) continue;
      findings.push(
        finding('P1', 'UNGUARDED_RES_JSON', rel, lineNumberAt(content, m.index), 'Unguarded `await res.json();` throws SyntaxError on non-JSON 500/HTML responses — use `.json().catch(() => ({}))`', m[0])
      );
    }

    // 2. Ignored Supabase { error } on mutating API routes
    if (rel.includes('/app/api/') || rel.includes('/app/actions/')) {
      for (const m of content.matchAll(/const\s*\{\s*data(?:\s*:\s*\w+)?\s*\}\s*=\s*await\s+\w+\s*\.from\(/g)) {
        findings.push(
          finding('P2', 'IGNORED_SUPABASE_ERROR', rel, lineNumberAt(content, m.index), 'Supabase query destructures `{ data }` without `{ error }` in server route/action', m[0])
        );
      }
    }
  }
  return findings;
}
