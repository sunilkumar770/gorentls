import fs from 'node:fs';
import { FRONTEND_SRC, walkFiles, relPath, lineNumberAt, finding } from './_utils.mjs';

export default async function scanHydrationAndPerf() {
  const findings = [];
  for (const file of walkFiles(FRONTEND_SRC)) {
    const content = fs.readFileSync(file, 'utf8');
    const rel = relPath(file);

    // 1. Browser-side writes to revoked tables (owner_payout_accounts, user_profiles)
    if (rel.endsWith('.tsx') && /^\s*['"]use client['"]/.test(content)) {
      for (const m of content.matchAll(/\.from\(\s*['"](owner_payout_accounts|user_profiles)['"]\s*\)\s*\.\s*(insert|update|upsert|delete)\(/g)) {
        findings.push(
          finding('P0', 'CLIENT_WRITE_REVOKED_TABLE', rel, lineNumberAt(content, m.index), `Client component writes directly to revoked table "${m[1]}" — must go through server API/action`, m[0])
        );
      }
    }

    // 2. Timezone-unsafe toLocaleDateString / toLocaleTimeString in UI components without timeZone
    if (rel.endsWith('.tsx') && !rel.includes('dateIST')) {
      for (const m of content.matchAll(/\.toLocale(?:Date|Time)String\(\s*\)/g)) {
        findings.push(
          finding('P2', 'HYDRATION_UNSAFE_LOCALE_DATE', rel, lineNumberAt(content, m.index), 'Bare toLocale*String() without explicit timeZone causes SSR/client hydration mismatch — use dateIST.ts', m[0])
        );
      }
    }
  }
  return findings;
}
