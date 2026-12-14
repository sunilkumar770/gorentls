import fs from 'node:fs';
import path from 'node:path';
import { FRONTEND_SRC, walkFiles, relPath, lineNumberAt, finding } from './_utils.mjs';

export default async function scanMiddlewareAndApiRbac() {
  const findings = [];
  const mwPath = path.join(FRONTEND_SRC, 'middleware.ts');
  if (fs.existsSync(mwPath)) {
    const mw = fs.readFileSync(mwPath, 'utf8');
    const ownerApiBlock = mw.match(/if\s*\(\s*isOwnerApi[\s\S]{0,450}/);
    if (ownerApiBlock && !ownerApiBlock[0].includes('fetchEdgeUserRole')) {
      findings.push(
        finding(
          'P0',
          'MW_OWNER_API_NO_DB_FALLBACK',
          relPath(mwPath),
          lineNumberAt(mw, ownerApiBlock.index),
          'middleware.ts rejects isOwnerApi without calling fetchEdgeUserRole(userId) — promoted owners with stale RENTER JWTs get 403!'
        )
      );
    }
  }

  const apiDir = path.join(FRONTEND_SRC, 'app', 'api');
  const routeFiles = walkFiles(apiDir, ['.ts']).filter((f) => f.endsWith('route.ts'));

  for (const file of routeFiles) {
    const content = fs.readFileSync(file, 'utf8');
    const rel = relPath(file);
    const isPrivileged = rel.includes('/api/owner/') || rel.includes('/api/admin/');
    const hasMutation = /export\s+async\s+function\s+(POST|PUT|PATCH|DELETE)\b/.test(content);

    if (isPrivileged && hasMutation) {
      const hasAuthGuard =
        /resolveServerAuthSession|requireOwner|requireAdmin|verifyHybridRequestAuth|requireSession|getAuthenticatedUser|resolveAuthenticatedOwner|resolveAuthenticatedAdmin|getCurrentUser/.test(content);
      if (!hasAuthGuard) {
        findings.push(finding('P0', 'API_MUTATION_NO_AUTH', rel, 1, 'Mutating /api/owner or /api/admin route has no server auth helper call'));
      }
      if (
        (rel.includes('/payout') || rel.includes('/fund-account') || rel.includes('/kyc')) &&
        !rel.includes('document-url') &&
        !content.includes('revalidatePath')
      ) {
        findings.push(finding('P2', 'API_MUTATION_NO_REVALIDATE', rel, 1, 'Payout/KYC mutating route does not call revalidatePath() (risk of stale RSC dashboard cache)'));
      }
    }
  }

  return findings;
}
