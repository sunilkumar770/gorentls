import fs from 'node:fs';
import path from 'node:path';
import { FRONTEND_SRC, walkFiles, relPath, lineNumberAt, finding } from './_utils.mjs';

const PUBLIC_UNAUTH_API_ROUTES = [
  '/api/health/route.ts',
  '/api/auth/verify-turnstile/route.ts',
  '/api/contact/route.ts',
  '/api/csp-report/route.ts',
  '/api/errors/route.ts',
  '/api/enquiries/route.ts',
  '/api/listings/route.ts',
  '/api/listings/[id]/route.ts',
  '/api/location/reverse-geocode/route.ts',
  '/api/maps/resolve-link/route.ts',
  '/api/maps/verify-place/route.ts',
  '/api/payments/quote/route.ts',
  '/api/payments/vehicle/quote/route.ts',
];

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
    const hasMutation = /export\s+(?:async\s+function|const)\s+(POST|PUT|PATCH|DELETE)\b/.test(content);

    // 1. /api/jobs/** and /api/cron/** must enforce CRON_SECRET or verifyCronSecret
    if (rel.includes('/api/jobs/') || rel.includes('/api/cron/')) {
      if (!/CRON_SECRET|verifyCronSecret/.test(content)) {
        findings.push(finding('P0', 'CRON_JOB_NO_SECRET', rel, 1, 'Scheduled job/cron route does not verify CRON_SECRET'));
      }
      continue;
    }

    // 2. Webhooks & payment callback must verify HMAC signature
    if (rel.includes('/api/webhooks/') || rel.includes('/api/razorpay/callback')) {
      if (!/x-razorpay-signature|createHmac|razorpay_signature/i.test(content)) {
        findings.push(finding('P0', 'WEBHOOK_NO_SIGNATURE_CHECK', rel, 1, 'Webhook/callback route missing HMAC signature verification'));
      }
      continue;
    }

    // 3. /api/admin/** must call admin-tier auth guards
    if (rel.includes('/api/admin/')) {
      const hasAdminGuard =
        /resolveAuthenticatedAdmin|assertAdmin|requireAdmin|allowedRoles:\s*\[[^\]]*['"]ADMIN['"]/.test(content);
      if (!hasAdminGuard) {
        findings.push(finding('P0', 'ADMIN_API_NO_ADMIN_GUARD', rel, 1, '/api/admin route handler does not enforce admin-tier auth guard'));
      }
    }

    // 4. RevalidatePath contract on mutating payout/fund-account/kyc routes
    if (
      (rel.includes('/api/owner/') || rel.includes('/api/admin/')) &&
      hasMutation &&
      (rel.includes('/payout') || rel.includes('/fund-account') || rel.includes('/kyc')) &&
      !rel.includes('document-url') &&
      !content.includes('revalidatePath')
    ) {
      findings.push(finding('P2', 'API_MUTATION_NO_REVALIDATE', rel, 1, 'Payout/KYC mutating route does not call revalidatePath() (risk of stale RSC dashboard cache)'));
    }

    // 5. All non-public mutating routes must verify session/token/auth
    const isIntentionalPublic = PUBLIC_UNAUTH_API_ROUTES.some((suffix) => rel.endsWith(suffix));
    if (hasMutation && !isIntentionalPublic) {
      const hasAuthGuard =
        /resolveServerAuthSession|requireOwner|requireAdmin|verifyHybridRequestAuth|requireSession|getAuthenticatedUser|resolveAuthenticatedOwner|resolveAuthenticatedAdmin|getCurrentUser|verifyAndParseToken|auth\.getUser|createApiHandler/.test(
          content
        );
      if (!hasAuthGuard) {
        findings.push(finding('P0', 'API_MUTATION_NO_AUTH', rel, 1, 'Mutating API route handler has no server authentication guard'));
      }
    }
  }

  return findings;
}
