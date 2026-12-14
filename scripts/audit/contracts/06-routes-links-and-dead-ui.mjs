import fs from 'node:fs';
import { FRONTEND_SRC, walkFiles, relPath, lineNumberAt, finding } from './_utils.mjs';

export default async function scanRoutesLinksAndDeadUi() {
  const findings = [];
  for (const file of walkFiles(FRONTEND_SRC, ['.tsx'])) {
    const content = fs.readFileSync(file, 'utf8');
    const rel = relPath(file);

    for (const m of content.matchAll(/href\s*=\s*["'](#|\s*)["']/g)) {
      findings.push(finding('P1', 'DEAD_HREF', rel, lineNumberAt(content, m.index), 'Dead placeholder href="#" or empty href', m[0]));
    }
    for (const m of content.matchAll(/onClick\s*=\s*\{\s*\(\s*\)\s*=>\s*\{\s*\}\s*\}/g)) {
      findings.push(finding('P1', 'DEAD_ONCLICK', rel, lineNumberAt(content, m.index), 'Empty no-op onClick={() => {}} handler', m[0]));
    }
    for (const m of content.matchAll(/<Link[^>]*href\s*=\s*(?:["']mailto:|{\s*[^}]*mailto:)/g)) {
      findings.push(finding('P2', 'MAILTO_IN_NEXT_LINK', rel, lineNumberAt(content, m.index), 'Use <a href="mailto:..."> instead of Next.js <Link> for mailto links', m[0]));
    }
    if (/^\s*['"]use client['"]/.test(content)) {
      for (const m of content.matchAll(/export\s+const\s+(preferredRegion|maxDuration|dynamic|revalidate)\s*=/g)) {
        findings.push(finding('P2', 'CLIENT_SEGMENT_CONFIG', rel, lineNumberAt(content, m.index), `Route segment config "${m[1]}" is ignored inside a 'use client' file`, m[0]));
      }
    }
  }
  return findings;
}
