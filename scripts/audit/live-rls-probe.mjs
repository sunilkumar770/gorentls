#!/usr/bin/env node
/**
 * Layer 9 — Real Staging Postgres & RLS Integration Probe
 * Strictly blocks Production (snxcehmbwdqrsyxjhene) to prevent mutating live customer data.
 */

const PROD_REF = 'snxcehmbwdqrsyxjhene';

const targetUrl = (
  process.env.STAGING_SUPABASE_URL ||
  process.env.NEXT_PUBLIC_SUPABASE_URL ||
  process.env.SUPABASE_URL ||
  ''
).trim();

const anonKey = (
  process.env.STAGING_SUPABASE_ANON_KEY ||
  process.env.NEXT_PUBLIC_SUPABASE_ANON_KEY ||
  ''
).trim();

if (!targetUrl) {
  console.error('[live-rls-probe] ERROR: STAGING_SUPABASE_URL or NEXT_PUBLIC_SUPABASE_URL is required.');
  process.exit(1);
}

if (targetUrl.toLowerCase().includes(PROD_REF)) {
  console.error(
    `[live-rls-probe] PRODUCTION_TARGET_BLOCKED: Refusing to probe Production database (${PROD_REF}). Point to Staging (edzjiusewnywczlybvss).`
  );
  process.exit(2);
}

if (!anonKey) {
  console.error('[live-rls-probe] ERROR: STAGING_SUPABASE_ANON_KEY or NEXT_PUBLIC_SUPABASE_ANON_KEY is required.');
  process.exit(1);
}

async function postRest(path, { method = 'GET', jwt = anonKey, body = undefined } = {}) {
  const res = await fetch(`${targetUrl.replace(/\/$/, '')}/rest/v1${path}`, {
    method,
    headers: {
      apikey: anonKey,
      Authorization: `Bearer ${jwt}`,
      'Content-Type': 'application/json',
      Prefer: 'return=representation',
    },
    body: body !== undefined ? JSON.stringify(body) : undefined,
  });
  const json = await res.json().catch(() => null);
  return { status: res.status, ok: res.ok, json };
}

async function run() {
  const failures = [];

  // 1. Anon cannot select from revoked users_public view
  const usersPublicRes = await postRest('/users_public?select=id&limit=1');
  if (usersPublicRes.ok) {
    failures.push(`Anon unexpectedly allowed to read users_public (status ${usersPublicRes.status})`);
  }

  // 2. Anon get_listing_review_stats(NULL / []) returns 0 rows (no full-table scan)
  const emptyStatsRes = await postRest('/rpc/get_listing_review_stats', {
    method: 'POST',
    body: { p_listing_ids: [] },
  });
  if (!emptyStatsRes.ok || !Array.isArray(emptyStatsRes.json) || emptyStatsRes.json.length !== 0) {
    failures.push(`get_listing_review_stats([]) did not return empty array: ${JSON.stringify(emptyStatsRes)}`);
  }

  // 3. Anon get_public_store_summary('') returns 0 rows (no empty wildcard enumeration)
  const emptyStoreRes = await postRest('/rpc/get_public_store_summary', {
    method: 'POST',
    body: { p_identifier: '' },
  });
  if (!emptyStoreRes.ok || !Array.isArray(emptyStoreRes.json) || emptyStoreRes.json.length !== 0) {
    failures.push(`get_public_store_summary('') did not return empty array: ${JSON.stringify(emptyStoreRes)}`);
  }

  // 4. Optional authenticated probes when STAGING_RENTER_JWT is provided
  const renterJwt = (process.env.STAGING_RENTER_JWT || '').trim();
  const victimOwnerId = (process.env.STAGING_OTHER_OWNER_ID || '00000000-0000-4000-8000-000000000099').trim();
  if (renterJwt) {
    const idorRes = await postRest('/rpc/get_owner_inventory', {
      method: 'POST',
      jwt: renterJwt,
      body: { p_owner_id: victimOwnerId },
    });
    if (idorRes.ok && Array.isArray(idorRes.json) && idorRes.json.length > 0) {
      failures.push('IDOR violation: get_owner_inventory returned rows for another owner');
    }

    // Verify payout_methods trigger blocks direct verified_at spoofing
    const spoofRes = await postRest('/payout_methods', {
      method: 'POST',
      jwt: renterJwt,
      body: {
        user_id: victimOwnerId,
        upi_id: 'attacker@okaxis',
        verified_at: new Date().toISOString(),
        razorpay_fund_account_id: 'fa_forged',
      },
    });
    if (spoofRes.ok) {
      failures.push('payout_methods trigger allowed client-forged verified_at / razorpay_fund_account_id');
    }
  }

  if (failures.length > 0) {
    console.error('[live-rls-probe] FAILED:\n - ' + failures.join('\n - '));
    process.exit(1);
  }

  console.log('[live-rls-probe] All Staging RLS/RPC probes passed.');
}

run().catch((err) => {
  console.error('[live-rls-probe] Fatal error:', err?.message || err);
  process.exit(1);
});
