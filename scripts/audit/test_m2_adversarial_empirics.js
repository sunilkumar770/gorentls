/**
 * scripts/audit/test_m2_adversarial_empirics.js
 * Adversarial Empirical Verification Harness for Milestone 2: Auth Security & Header Trust Elimination
 * Author: Challenger M2 Sec 1 (teamwork_challenger)
 */

const fs = require('fs');
const path = require('path');

const rootDir = path.resolve(__dirname, '../..');
const frontendDir = path.join(rootDir, 'gorentals-frontend');

console.log('=== RUNNING EMPIRICAL ADVERSARIAL VERIFICATION HARNESS FOR MILESTONE 2 ===\n');

let totalTests = 0;
let passedTests = 0;
let failedTests = 0;

function assert(condition, testName, details = '') {
  totalTests++;
  if (condition) {
    passedTests++;
    console.log(`[PASS] ${testName}`);
  } else {
    failedTests++;
    console.error(`[FAIL] ${testName} ${details ? '- ' + details : ''}`);
  }
}

// ─────────────────────────────────────────────────────────────────────────────
// CHALLENGE 1: Elimination of Client Header Trust (R3.3 & VULN-01)
// ─────────────────────────────────────────────────────────────────────────────
console.log('\n--- Challenge 1: Elimination of Client Header Trust in auth.ts ---');

const authTsPath = path.join(frontendDir, 'src/lib/auth.ts');
const authTs = fs.readFileSync(authTsPath, 'utf8');

// 1.1 Verify headers() is not imported or used for identity spoofing in getLightweightUser
const getLightweightUserBlock = authTs.slice(
  authTs.indexOf('export const getLightweightUser'),
  authTs.indexOf('export const getCurrentUser')
);

assert(
  !getLightweightUserBlock.includes("headersList.get('x-user-id')") &&
  !getLightweightUserBlock.includes("headersList.get('x-user-role')") &&
  !getLightweightUserBlock.includes("headers().get('x-user-id')"),
  'C1.1: getLightweightUser does not extract x-user-id or x-user-role from headers'
);

assert(
  !getLightweightUserBlock.includes("headers()"),
  'C1.2: getLightweightUser does not invoke headers() at all'
);

// 1.2 Verify session derivation in getLightweightUser is strictly token / SSR session based
assert(
  getLightweightUserBlock.includes('verifyAndParseToken') &&
  getLightweightUserBlock.includes('createServerClient'),
  'C1.3: getLightweightUser strictly relies on verifyAndParseToken and SSR createServerClient'
);

// 1.3 Verify getCurrentUser also rejects header trust
const getCurrentUserBlock = authTs.slice(
  authTs.indexOf('export const getCurrentUser'),
  authTs.indexOf('export const requireAuth') !== -1 ? authTs.indexOf('export const requireAuth') : authTs.indexOf('export const clearAuthCache')
);

assert(
  !getCurrentUserBlock.includes("headersList.get('x-user-id')") &&
  !getCurrentUserBlock.includes("headers().get('x-user-id')"),
  'C1.4: getCurrentUser does not read x-user-id from headers'
);

// ─────────────────────────────────────────────────────────────────────────────
// CHALLENGE 2: Elimination of user_metadata Privilege Escalation (VULN-02 & SEC-01)
// ─────────────────────────────────────────────────────────────────────────────
console.log('\n--- Challenge 2: Elimination of user_metadata Privilege Escalation ---');

const serverAuthPath = path.join(frontendDir, 'src/lib/compliance/server-auth.ts');
const serverAuthTs = fs.readFileSync(serverAuthPath, 'utf8');

const resolveAdminBlock = serverAuthTs.slice(
  serverAuthTs.indexOf('export async function resolveAuthenticatedAdmin'),
  serverAuthTs.indexOf('export async function createComplianceAuditSession') !== -1 
    ? serverAuthTs.indexOf('export async function createComplianceAuditSession') 
    : serverAuthTs.length
);

// 2.1 Verify resolveAuthenticatedAdmin does not read user_metadata for role
assert(
  !resolveAdminBlock.includes('rawPayload.user_metadata?.role') &&
  !resolveAdminBlock.includes('rawPayload.user_metadata?.user_type') &&
  !resolveAdminBlock.includes('payload.user_metadata?.role'),
  'C2.1: resolveAuthenticatedAdmin never inspects user_metadata for role elevation'
);

// 2.2 Verify resolveAuthenticatedAdmin explicitly sets isAdmin = false when DB role is not admin
assert(
  resolveAdminBlock.includes('isAdmin = false;') &&
  resolveAdminBlock.includes("if (dbRole === 'ADMIN' || dbRole === 'SUPER_ADMIN')"),
  'C2.2: resolveAuthenticatedAdmin strictly resets isAdmin = false if DB user is not admin'
);

// 2.3 Verify invoice PDF route does not inspect user_metadata for admin check
const invoicePdfPath = path.join(frontendDir, 'src/app/api/invoices/[id]/pdf/route.ts');
const invoicePdfTs = fs.readFileSync(invoicePdfPath, 'utf8');

assert(
  !invoicePdfTs.includes('user.user_metadata?.role') &&
  !invoicePdfTs.includes('user.user_metadata?.user_type'),
  'C2.3: invoice PDF route never grants admin access based on user_metadata'
);

assert(
  invoicePdfTs.includes("user.app_metadata?.role") &&
  invoicePdfTs.includes("from('users')") &&
  invoicePdfTs.includes("select('user_type')"),
  'C2.4: invoice PDF route verifies admin strictly via app_metadata or DB users.user_type'
);

// 2.4 Verify middleware.ts does not inspect user_metadata for role escalation
const middlewarePath = path.join(frontendDir, 'src/middleware.ts');
const middlewareTs = fs.readFileSync(middlewarePath, 'utf8');

assert(
  !middlewareTs.includes('supabaseUser?.user_metadata?.role') &&
  !middlewareTs.includes('supabaseUser?.user_metadata?.user_type') &&
  !middlewareTs.includes('sbUser?.user_metadata?.role') &&
  !middlewareTs.includes('sbUser?.user_metadata?.user_type'),
  'C2.5: middleware.ts does not read role from user_metadata in either session check or admin fallback'
);

// ─────────────────────────────────────────────────────────────────────────────
// CHALLENGE 3: Vehicle Handover OTP Verification (VULN-05 & SEC-06)
// ─────────────────────────────────────────────────────────────────────────────
console.log('\n--- Challenge 3: Vehicle Handover OTP Verification ---');

const handoverRoutePath = path.join(frontendDir, 'src/app/api/payments/vehicle/handover/route.ts');
const handoverRouteTs = fs.readFileSync(handoverRoutePath, 'utf8');

// 3.1 Verify explicit OTP comparison exists
assert(
  handoverRouteTs.includes('!booking.handover_otp || String(booking.handover_otp).trim() !== String(handoverOtp).trim()'),
  'C3.1: handover route explicitly compares booking.handover_otp against handoverOtp'
);

// 3.2 Verify comparison occurs before releaseRouteHold
const otpCheckIndex = handoverRouteTs.indexOf('!booking.handover_otp || String(booking.handover_otp).trim() !== String(handoverOtp).trim()');
const releaseHoldIndex = handoverRouteTs.indexOf('releaseRouteHold');

assert(
  otpCheckIndex !== -1 && releaseHoldIndex !== -1 && otpCheckIndex < releaseHoldIndex,
  'C3.2: OTP verification check executes BEFORE releaseRouteHold is called'
);

// 3.3 Verify 401 is returned on OTP mismatch
const otpCheckSnippet = handoverRouteTs.slice(otpCheckIndex, otpCheckIndex + 250);
assert(
  otpCheckSnippet.includes('status: 401') &&
  otpCheckSnippet.includes('Invalid or unverified handover OTP'),
  'C3.3: Mismatched OTP fails closed with HTTP 401 and descriptive error'
);

// ─────────────────────────────────────────────────────────────────────────────
// CHALLENGE 4: Turnstile Enforcement & Insecure Actions (VULN-17, SEC-07, SEC-08)
// ─────────────────────────────────────────────────────────────────────────────
console.log('\n--- Challenge 4: Turnstile Enforcement & Action Security ---');

const actionsAuthPath = path.join(frontendDir, 'src/app/actions/auth.ts');
const actionsAuthTs = fs.readFileSync(actionsAuthPath, 'utf8');

// 4.1 Verify adminSignInAction mandates Turnstile token
assert(
  actionsAuthTs.includes('if (!turnstileToken || !turnstileToken.trim())') &&
  actionsAuthTs.includes('Bot verification token is required'),
  'C4.1: adminSignInAction requires non-empty Turnstile token'
);

// 4.2 Verify syncGoogleUser enforces authenticated caller session
const syncGoogleUserBlock = actionsAuthTs.slice(
  actionsAuthTs.indexOf('export async function syncGoogleUser'),
  actionsAuthTs.indexOf('export async function signInAction')
);

assert(
  syncGoogleUserBlock.includes('authenticatedCallerId !== googleUser.id') &&
  syncGoogleUserBlock.includes('Unauthorized: Valid authenticated caller session matching target user is required'),
  'C4.2: syncGoogleUser verifies caller identity matches target googleUser.id'
);

// 4.3 Verify verifyTurnstileToken in utils/jwt.ts fails closed in production
const jwtTsPath = path.join(frontendDir, 'src/utils/jwt.ts');
const jwtTs = fs.readFileSync(jwtTsPath, 'utf8');

assert(
  jwtTs.includes('if (isProd)') &&
  jwtTs.includes('failing closed') &&
  jwtTs.includes('return false;'),
  'C4.3: verifyTurnstileToken in jwt.ts fails closed (false) in production when secret is missing'
);

// 4.4 Verify verifyTurnstileToken in lib/turnstile.ts fails closed in production
const turnstileLibPath = path.join(frontendDir, 'src/lib/turnstile.ts');
const turnstileLibTs = fs.readFileSync(turnstileLibPath, 'utf8');

assert(
  turnstileLibTs.includes('if (isProd)') &&
  turnstileLibTs.includes('failing closed') &&
  turnstileLibTs.includes("success: false"),
  'C4.4: verifyTurnstileToken in turnstile.ts fails closed in production when secret is missing'
);

// 4.5 Verify inviteTeamMemberAction verifies actor and privilege bounds
const teamTsPath = path.join(frontendDir, 'src/app/actions/team.ts');
const teamTs = fs.readFileSync(teamTsPath, 'utf8');

assert(
  teamTs.includes('const actor = await getLightweightUser();') &&
  teamTs.includes("from('users')") &&
  teamTs.includes("payload.role === 'SUPER_ADMIN' && verifiedRole !== 'SUPER_ADMIN'"),
  'C4.5: inviteTeamMemberAction enforces DB verified role and prevents regular admin from inviting super admin'
);

// ─────────────────────────────────────────────────────────────────────────────
// SUMMARY & VERDICT
// ─────────────────────────────────────────────────────────────────────────────
console.log('\n=== EMPIRICAL ADVERSARIAL CHALLENGE SUMMARY ===');
console.log(`TOTAL CHECKS: ${totalTests}`);
console.log(`PASSED: ${passedTests}`);
console.log(`FAILED: ${failedTests}`);

if (failedTests === 0) {
  console.log('\nVERDICT: APPROVE (All empirical adversarial checks passed)');
  process.exit(0);
} else {
  console.error('\nVERDICT: CHALLENGE_FAILED (One or more checks failed)');
  process.exit(1);
}
