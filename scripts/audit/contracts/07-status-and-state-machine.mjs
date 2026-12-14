import fs from 'node:fs';
import { FRONTEND_SRC, walkFiles, relPath, lineNumberAt, finding } from './_utils.mjs';

export default async function scanStatusAndStateMachine() {
  const findings = [];
  for (const file of walkFiles(FRONTEND_SRC)) {
    const content = fs.readFileSync(file, 'utf8');
    const rel = relPath(file);

    // 1. Booking owner actions checking only 'PENDING' without AWAITING_APPROVAL / PENDING_OWNER_REVIEW
    for (const m of content.matchAll(/isOwner\s*&&\s*booking\.status\s*===\s*['"]PENDING['"]\s*&&/g)) {
      findings.push(finding('P1', 'BOOKING_PENDING_STATUS_GAP', rel, lineNumberAt(content, m.index), 'Owner booking check only matches PENDING — omits AWAITING_APPROVAL and PENDING_OWNER_REVIEW', m[0]));
    }

    // 2. Case-sensitive javascript: / data: scheme checks
    for (const m of content.matchAll(/\.startsWith\(\s*['"](?:javascript:|data:)['"]\s*\)/g)) {
      findings.push(finding('P1', 'CASE_SENSITIVE_SCHEME_CHECK', rel, lineNumberAt(content, m.index), 'Case-sensitive scheme blocklist can be bypassed with JavaScript:/DATA: — use case-insensitive regex', m[0]));
    }

    // 3. Hardcoded fake trend strings
    for (const m of content.matchAll(/['"]\+14\.5%['"]/g)) {
      findings.push(finding('P2', 'HARDCODED_FAKE_METRIC', rel, lineNumberAt(content, m.index), 'Hardcoded fake trend metric detected in UI', m[0]));
    }
  }
  return findings;
}
