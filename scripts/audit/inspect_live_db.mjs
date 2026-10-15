import { createRequire } from 'module';
import path from 'path';
import { fileURLToPath } from 'url';

const __filename = fileURLToPath(import.meta.url);
const __dirname = path.dirname(__filename);
const frontendDir = path.resolve(__dirname, '../../gorentals-frontend');
const require = createRequire(path.join(frontendDir, 'package.json'));

const { createClient } = require('@supabase/supabase-js');
const dotenv = require('dotenv');

dotenv.config({ path: path.join(frontendDir, '.env.local') });

const supabaseUrl = process.env.NEXT_PUBLIC_SUPABASE_URL || process.env.SUPABASE_URL;
const supabaseKey = process.env.SUPABASE_SERVICE_ROLE_KEY;

if (!supabaseUrl || !supabaseKey) {
  console.error('Missing Supabase URL or Service Role Key in environment.');
  process.exit(1);
}

const supabase = createClient(supabaseUrl, supabaseKey, {
  auth: { autoRefreshToken: false, persistSession: false },
});

async function runAudit() {
  console.log('================================================================');
  console.log('LIVE DATABASE READ-ONLY AUDIT FOR PRODUCTION INCIDENT REVIEW');
  console.log(`Target: ${supabaseUrl}`);
  console.log(`Timestamp: ${new Date().toISOString()}`);
  console.log('================================================================\n');

  // 1. Storage Buckets via Storage API
  console.log('--- 1. STORAGE BUCKETS (via supabase.storage.listBuckets) ---');
  try {
    const { data: buckets, error: bError } = await supabase.storage.listBuckets();
    if (bError) {
      console.error('Error fetching buckets:', bError.message);
    } else {
      console.log(JSON.stringify(buckets, null, 2));
    }
  } catch (err) {
    console.error('Bucket list exception:', err);
  }

  // 2. Check schema_migrations
  console.log('\n--- 2. SCHEMA MIGRATIONS TABLE ---');
  try {
    const { data: migs, error: mErr } = await supabase
      .schema('supabase_migrations')
      .from('schema_migrations')
      .select('*')
      .order('version', { ascending: false })
      .limit(20);
    if (mErr) {
      console.log('Direct query on supabase_migrations.schema_migrations:', mErr.message);
      // Try public.schema_migrations
      const { data: pMigs, error: pErr } = await supabase.from('schema_migrations').select('*');
      if (pErr) {
        console.log('Direct query on public.schema_migrations:', pErr.message);
      } else {
        console.log('Found in public schema:', pMigs);
      }
    } else {
      console.log('Found in supabase_migrations:', migs);
    }
  } catch (err) {
    console.error('Migration query exception:', err.message);
  }

  // 3. owner_accounts Inspection
  console.log('\n--- 3. PUBLIC.OWNER_ACCOUNTS (Row Count & Statuses) ---');
  try {
    const { data: accounts, count, error: accErr } = await supabase
      .from('owner_accounts')
      .select('id, user_id, onboarding_status, marketplace_status, legal_name, created_at', { count: 'exact' });
    if (accErr) {
      console.error('Error fetching owner_accounts:', accErr.message);
    } else {
      console.log(`Total rows in owner_accounts: ${count}`);
      console.log(JSON.stringify(accounts, null, 2));
    }
  } catch (err) {
    console.error('owner_accounts exception:', err.message);
  }

  // 4. owner_compliance_decisions Inspection
  console.log('\n--- 4. PUBLIC.OWNER_COMPLIANCE_DECISIONS (Row Count & Sample) ---');
  try {
    const { data: decisions, count: dCount, error: dErr } = await supabase
      .from('owner_compliance_decisions')
      .select('id, owner_id, derived_segment, legacy_category, rule_version, created_at', { count: 'exact' });
    if (dErr) {
      console.error('Error fetching owner_compliance_decisions:', dErr.message);
    } else {
      console.log(`Total rows in owner_compliance_decisions: ${dCount}`);
      console.log(JSON.stringify(decisions, null, 2));
    }
  } catch (err) {
    console.error('decisions exception:', err.message);
  }

  // 5. Sensitive Data Audit on owner_kyc_applications
  console.log('\n--- 5. SENSITIVE DATA AUDIT: PUBLIC.OWNER_KYC_APPLICATIONS ---');
  try {
    const { data: kycApps, count: kCount, error: kErr } = await supabase
      .from('owner_kyc_applications')
      .select('id, user_id, status, passkey, aadhaar_front_url, created_at', { count: 'exact' });
    if (kErr) {
      console.error('Error fetching owner_kyc_applications:', kErr.message);
    } else {
      console.log(`Total rows in owner_kyc_applications: ${kCount}`);
      const redacted = kycApps.map(app => ({
        id: app.id,
        user_id: app.user_id,
        status: app.status,
        passkey_format: app.passkey ? (app.passkey.startsWith('$2') || app.passkey.length > 50 ? 'HASHED_OR_ENCRYPTED' : `PLAINTEXT_LENGTH_${app.passkey.length}`) : 'NULL',
        aadhaar_front_url_type: app.aadhaar_front_url ? (app.aadhaar_front_url.startsWith('http') ? 'PUBLIC_OR_SIGNED_HTTP_URL' : 'STORAGE_PATH') : 'NULL',
        aadhaar_front_sample_prefix: app.aadhaar_front_url ? app.aadhaar_front_url.split('?')[0].substring(0, 60) + '...' : 'NULL',
        created_at: app.created_at
      }));
      console.log(JSON.stringify(redacted, null, 2));
    }
  } catch (err) {
    console.error('kyc_applications exception:', err.message);
  }

  // 6. user_profiles KYC status distribution
  console.log('\n--- 6. PUBLIC.USER_PROFILES KYC STATUS DISTRIBUTION ---');
  try {
    const { data: profiles, error: pErr } = await supabase
      .from('user_profiles')
      .select('kyc_status, kyc_document_type');
    if (pErr) {
      console.error('Error fetching user_profiles:', pErr.message);
    } else {
      const stats = {};
      profiles.forEach(p => {
        const key = p.kyc_status || 'NULL';
        stats[key] = (stats[key] || 0) + 1;
      });
      console.log('kyc_status counts:', stats);
    }
  } catch (err) {
    console.error('user_profiles exception:', err.message);
  }

  // 7. Test pg_catalog or information_schema queries via RPC if available
  console.log('\n--- 7. CATALOG / RPC INSPECTION ---');
  try {
    const { data: rpcData, error: rpcErr } = await supabase.rpc('get_admin_dashboard_stats');
    if (rpcErr) {
      console.log('get_admin_dashboard_stats:', rpcErr.message);
    } else {
      console.log('get_admin_dashboard_stats output:', rpcData);
    }
  } catch (err) {
    console.log('RPC check:', err.message);
  }
}

runAudit();
