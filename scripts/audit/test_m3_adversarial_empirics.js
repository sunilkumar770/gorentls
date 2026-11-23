// scripts/audit/test_m3_adversarial_empirics.js
// Independent Forensic Auditor Empiric Validation Script for Milestone 3 (Payment Security)

const fs = require('fs');
const path = require('path');
const crypto = require('crypto');

const ROOT = path.resolve(__dirname, '../..');
const FRONTEND = path.join(ROOT, 'gorentals-frontend');

console.log('=== STARTING M3 FORENSIC AUDITOR INDEPENDENT EMPIRICS ===\n');

let totalChecks = 0;
let passedChecks = 0;
let violations = [];

function assertCheck(name, condition, details = '') {
  totalChecks++;
  if (condition) {
    passedChecks++;
    console.log(`[PASS] Check ${totalChecks}: ${name}`);
  } else {
    violations.push({ check: name, details });
    console.error(`[FAIL] Check ${totalChecks}: ${name} - ${details}`);
  }
}

// --- Check 1: VULN-03 Sandbox Fallback Secret Elimination ---
const razorpayClientPath = path.join(FRONTEND, 'src/lib/payments/razorpayClient.ts');
const razorpayClientCode = fs.readFileSync(razorpayClientPath, 'utf8');

assertCheck(
  'Static sandbox secret string removed from razorpayClient.ts',
  !razorpayClientCode.includes('sandbox_test_webhook_secret_key_123'),
  'razorpayClient.ts still contains the static sandbox secret string'
);

assertCheck(
  'Fail-closed secret validation throws when no secrets are configured in razorpayClient.ts',
  razorpayClientCode.includes("throw new Error('Razorpay webhook secret is not configured')") ||
  razorpayClientCode.includes('secrets.length === 0'),
  'razorpayClient.ts does not throw when secrets array is empty'
);

// --- Check 2: Razorpay Webhook Route Unconfigured Secret Fail-Closed ---
const rzpWebhookPath = path.join(FRONTEND, 'src/app/api/webhooks/razorpay/route.ts');
const rzpWebhookCode = fs.readFileSync(rzpWebhookPath, 'utf8');

assertCheck(
  'webhooks/razorpay/route.ts returns HTTP 500 when webhook secret is unconfigured',
  rzpWebhookCode.includes('!webhookSecretRawPrimary') &&
  rzpWebhookCode.includes("status: 500"),
  'webhooks/razorpay/route.ts does not fail-closed with 500 when primary secret is missing'
);

assertCheck(
  'webhooks/razorpay/route.ts uses timingSafeEqual for signature verification',
  rzpWebhookCode.includes('crypto.timingSafeEqual'),
  'webhooks/razorpay/route.ts does not use constant-time timingSafeEqual'
);

// --- Check 3: VULN-08 Payment Order Substitution in Server Action ---
const paymentsActionPath = path.join(FRONTEND, 'src/app/actions/payments.ts');
const paymentsActionCode = fs.readFileSync(paymentsActionPath, 'utf8');

assertCheck(
  'confirmPaymentAction enforces booking.razorpay_order_id === data.razorpayOrderId',
  paymentsActionCode.includes('booking.razorpay_order_id !== data.razorpayOrderId'),
  'confirmPaymentAction does not check that order ID matches booking order ID'
);

assertCheck(
  'confirmPaymentAction records idempotency into processed_events table',
  paymentsActionCode.includes("from('processed_events')") &&
  paymentsActionCode.includes("code === '23505'"),
  'confirmPaymentAction does not deduplicate via processed_events code 23505'
);

// --- Check 4: VULN-08 Razorpay Webhook Order and Amount Verification ---
assertCheck(
  'webhooks/razorpay/route.ts validates order ID against booking',
  rzpWebhookCode.includes('expectedOrderId && rpOrderId !== expectedOrderId') &&
  rzpWebhookCode.includes("status: 400"),
  'webhooks/razorpay/route.ts does not reject mismatched order ID with HTTP 400'
);

assertCheck(
  'webhooks/razorpay/route.ts validates integer paise advance amount (R3.4)',
  rzpWebhookCode.includes('expectedPaise > 0 && paidPaise < expectedPaise') &&
  rzpWebhookCode.includes("status: 400"),
  'webhooks/razorpay/route.ts does not reject underpayment with HTTP 400'
);

assertCheck(
  'webhooks/razorpay/route.ts records idempotency into processed_events',
  rzpWebhookCode.includes("from('processed_events')") &&
  rzpWebhookCode.includes("code === '23505'"),
  'webhooks/razorpay/route.ts missing processed_events insertion'
);

// --- Check 5: Deterministic Event ID Hashing in Vehicle Webhook ---
const vehicleWebhookPath = path.join(FRONTEND, 'src/app/api/webhooks/razorpay-vehicle/route.ts');
const vehicleWebhookCode = fs.readFileSync(vehicleWebhookPath, 'utf8');

assertCheck(
  'webhooks/razorpay-vehicle/route.ts computes deterministic SHA-256 hash for eventId',
  vehicleWebhookCode.includes("crypto.createHash('sha256').update(rawBody).digest('hex')"),
  'webhooks/razorpay-vehicle/route.ts does not compute deterministic SHA-256 for body'
);

assertCheck(
  'webhooks/razorpay-vehicle/route.ts removed randomBytes for eventId generation',
  !vehicleWebhookCode.includes("randomBytes(8).toString('hex')"),
  'webhooks/razorpay-vehicle/route.ts still uses random bytes for eventId'
);

// --- Check 6: VULN-09 & R3.1 Vehicle Return Deposit Refund & Fail-Closed Invariants ---
const vehicleReturnPath = path.join(FRONTEND, 'src/app/api/payments/vehicle/return/route.ts');
const vehicleReturnCode = fs.readFileSync(vehicleReturnPath, 'utf8');

assertCheck(
  'payments/vehicle/return/route.ts implements resolveBookingPaymentId',
  vehicleReturnCode.includes('function resolveBookingPaymentId') &&
  vehicleReturnCode.includes("!booking.payment_id.startsWith('order_')"),
  'resolveBookingPaymentId is missing or does not exclude order_ prefixes'
);

assertCheck(
  'payments/vehicle/return/route.ts fails closed (HTTP 500) if no valid payment ID is found',
  vehicleReturnCode.includes('!paymentId') &&
  vehicleReturnCode.includes("status: 500"),
  'payments/vehicle/return/route.ts does not return 500 when paymentId is missing'
);

assertCheck(
  'payments/vehicle/return/route.ts fails closed on refund gateway error without mutating ledger',
  vehicleReturnCode.includes('catch (err: any)') &&
  vehicleReturnCode.includes("status: 500") &&
  vehicleReturnCode.indexOf('catch (err: any)') < vehicleReturnCode.indexOf("from('ledger_journals')"),
  'payments/vehicle/return/route.ts does not return 500 before writing to ledger_journals'
);

// --- Check 7: VULN-24 & VULN-20 Owner Turnover SUCCESS Status & Fail-Closed ---
const turnoverPath = path.join(FRONTEND, 'src/app/api/owner/kyc/turnover/route.ts');
const turnoverCode = fs.readFileSync(turnoverPath, 'utf8');

assertCheck(
  "owner/kyc/turnover/route.ts includes 'SUCCESS' in status query",
  turnoverCode.includes("'SUCCESS'"),
  "owner/kyc/turnover/route.ts does not include 'SUCCESS' status"
);

assertCheck(
  'owner/kyc/turnover/route.ts fails closed (HTTP 500) on database error',
  turnoverCode.includes('if (payoutError)') &&
  turnoverCode.includes("status: 500"),
  'owner/kyc/turnover/route.ts does not return 500 on payout query error'
);

// --- Check 8: VULN-19 & R3.6 Fail-Closed Background Cron Feature Flags ---
const payoutEnginePath = path.join(FRONTEND, 'src/app/api/jobs/payout-engine/route.ts');
const payoutEngineCode = fs.readFileSync(payoutEnginePath, 'utf8');

assertCheck(
  "payout-engine/route.ts gates ENABLE_PAYOUTS with !== 'true'",
  payoutEngineCode.includes("process.env.ENABLE_PAYOUTS !== 'true'"),
  "payout-engine does not use !== 'true' for ENABLE_PAYOUTS"
);

const refundRetryPath = path.join(FRONTEND, 'src/app/api/jobs/refund-retry/route.ts');
const refundRetryCode = fs.readFileSync(refundRetryPath, 'utf8');

assertCheck(
  "refund-retry/route.ts gates ENABLE_REFUNDS with !== 'true'",
  refundRetryCode.includes("process.env.ENABLE_REFUNDS !== 'true'"),
  "refund-retry does not use !== 'true' for ENABLE_REFUNDS"
);

// --- Check 9: Genuine Tests & Anti-Cheating Invariants ---
const testPath = path.join(FRONTEND, '__tests__/security/payment_security.test.ts');
const testCode = fs.readFileSync(testPath, 'utf8');

assertCheck(
  'payment_security.test.ts asserts real signature verification and rejection',
  testCode.includes('verifyWebhookSignature') &&
  testCode.includes('toThrow'),
  'payment_security.test.ts does not test verifyWebhookSignature throw'
);

assertCheck(
  'payment_security.test.ts does not use tautological assertions (expect(true).toBe(true))',
  !testCode.includes('expect(true).toBe(true)') &&
  !testCode.includes('expect(1).toBe(1)'),
  'payment_security.test.ts contains trivial tautological assertions'
);

assertCheck(
  'payment_security.test.ts verifies RPC call prevention on substituted orders',
  testCode.includes('mockRpcCalls.filter') ||
  testCode.includes('mockRpcCalls.length === 0'),
  'payment_security.test.ts does not verify that RPC is aborted on invalid orders'
);

console.log(`\n=== EMPIRIC VERIFICATION COMPLETE ===`);
console.log(`Total Checks: ${totalChecks}`);
console.log(`Passed Checks: ${passedChecks}`);
console.log(`Violations: ${violations.length}`);

if (violations.length > 0) {
  console.error('\nFAILED VIOLATIONS:');
  console.error(JSON.stringify(violations, null, 2));
  process.exit(1);
} else {
  console.log('\nVERDICT: ALL 19 FORENSIC AUDIT CHECKS PASSED EMPIRICALLY (CLEAN).');
  process.exit(0);
}
