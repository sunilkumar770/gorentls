#!/usr/bin/env node
/**
 * scripts/verify_live_migration.js
 * 
 * Production Runtime Smoke Probe & Health Check
 * Verifies live connection, PostgREST schema cache, core table accessibility,
 * and key database invariants across staging or live production.
 */

const fs = require('fs');
const path = require('path');

function loadEnvFile(filePath) {
  if (!fs.existsSync(filePath)) return;
  const content = fs.readFileSync(filePath, 'utf-8');
  for (const line of content.split('\n')) {
    const trimmed = line.trim();
    if (!trimmed || trimmed.startsWith('#')) continue;
    const eqIdx = trimmed.indexOf('=');
    if (eqIdx !== -1) {
      const key = trimmed.slice(0, eqIdx).trim();
      let val = trimmed.slice(eqIdx + 1).trim();
      if ((val.startsWith('"') && val.endsWith('"')) || (val.startsWith("'") && val.endsWith("'"))) {
        val = val.slice(1, -1);
      }
      if (!process.env[key]) {
        process.env[key] = val;
      }
    }
  }
}

loadEnvFile(path.resolve(__dirname, '../gorentals-frontend/.env.local'));
loadEnvFile(path.resolve(process.cwd(), '.env.local'));
loadEnvFile(path.resolve(process.cwd(), '.env'));

const { createClient } = require(path.resolve(__dirname, '../gorentals-frontend/node_modules/@supabase/supabase-js'));

// CLI argument parsing for overrides
const args = process.argv.slice(2);
let cliUrl = null;
let cliKey = null;

for (const arg of args) {
  if (arg.startsWith('--url=')) {
    cliUrl = arg.replace('--url=', '').trim();
  } else if (arg.startsWith('--key=')) {
    cliKey = arg.replace('--key=', '').trim();
  }
}

const supabaseUrl = cliUrl || process.env.NEXT_PUBLIC_SUPABASE_URL || process.env.SUPABASE_URL;
const supabaseKey = cliKey || (cliUrl ? (process.env.NEXT_PUBLIC_SUPABASE_ANON_KEY || process.env.SUPABASE_ANON_KEY) : (process.env.SUPABASE_SERVICE_ROLE_KEY || process.env.NEXT_PUBLIC_SUPABASE_ANON_KEY || process.env.SUPABASE_ANON_KEY));

if (!supabaseUrl || !supabaseKey) {
  console.error('❌ Missing Supabase URL or Key in environment.');
  process.exit(1);
}

const supabase = createClient(supabaseUrl, supabaseKey);

async function checkTable(table, queryBuilder) {
  try {
    const res = await queryBuilder;
    if (res.error) {
      return { table, ok: false, error: res.error.message, code: res.error.code };
    }
    return { table, ok: true, count: Array.isArray(res.data) ? res.data.length : (res.count ?? 1) };
  } catch (err) {
    return { table, ok: false, error: err.message };
  }
}

async function main() {
  console.log('============================================================');
  console.log(`🔍 RUNTIME DATABASE HEALTH PROBE`);
  console.log(`Target: ${supabaseUrl}`);
  console.log('============================================================\n');

  const probes = [
    { name: 'user_profiles', run: supabase.from('user_profiles').select('id, user_id, kyc_status, kyc_rejection_reason').limit(1) },
    { name: 'owner_accounts', run: supabase.from('owner_accounts').select('id, user_id, legal_name, marketplace_status').limit(1) },
    { name: 'owner_kyc_applications', run: supabase.from('owner_kyc_applications').select('id, user_id, status, google_business_url, google_rating').limit(1) },
    { name: 'listings', run: supabase.from('listings').select('id, title, category, is_published').limit(1) },
    { name: 'trust_scores', run: supabase.from('trust_scores').select('user_id, average_rating, total_reviews').limit(1) },
    { name: 'handover_logs', run: supabase.from('handover_logs').select('id, booking_id, log_type').limit(1) },
    { name: 'csp_violations', run: supabase.from('csp_violations').select('id, violated_directive').limit(1) },
    { name: 'processed_events', run: supabase.from('processed_events').select('razorpay_payment_id, source').limit(1) },
    { name: 'invoice_generation_jobs', run: supabase.from('invoice_generation_jobs').select('id, booking_id, status').limit(1) },
    { name: 'store_public_ratings (view)', run: supabase.from('store_public_ratings').select('user_id, store_name, google_rating').limit(1) },
    { name: 'feature_flags', run: supabase.from('feature_flags').select('id, payments_enabled, sandbox_enabled').limit(1) }
  ];

  let failures = 0;
  for (const p of probes) {
    const res = await checkTable(p.name, p.run);
    if (res.ok) {
      console.log(`  ✅ [OK] ${p.name.padEnd(30)} accessible`);
    } else {
      console.log(`  ❌ [FAIL] ${p.name.padEnd(30)} Error: ${res.error} (Code: ${res.code || 'N/A'})`);
      failures++;
    }
  }

  // Check vehicle scrub compliance
  console.log('\n--- Regulatory Transport Compliance Check ---');
  const { data: vehicleListings, error: vehicleErr } = await supabase
    .from('listings')
    .select('id, title, category, is_published')
    .in('category', ['cars', 'car', 'bikes', 'bike', 'vehicles'])
    .eq('is_published', true);

  if (vehicleErr) {
    console.log(`  ⚠️ Could not verify vehicle listing scrub: ${vehicleErr.message}`);
  } else if (vehicleListings && vehicleListings.length > 0) {
    console.log(`  ❌ [NON-COMPLIANT] ${vehicleListings.length} published vehicle listings found in equipment marketplace!`);
    failures++;
  } else {
    console.log('  ✅ [COMPLIANT] 0 published vehicle listings in equipment marketplace.');
  }

  console.log('\n============================================================');
  if (failures === 0) {
    console.log('🎉 ALL RUNTIME PROBES PASSED: Database schema is live and healthy.');
    console.log('============================================================');
    process.exit(0);
  } else {
    console.log(`💥 ${failures} PROBE(S) FAILED: Check permissions, RLS policies, or PostgREST cache.`);
    console.log('============================================================');
    process.exit(1);
  }
}

main().catch(err => {
  console.error('Fatal probe execution exception:', err);
  process.exit(1);
});
