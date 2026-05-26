/**
 * GoRentals - SMTP and Email Delivery Verification Utility
 * 
 * This script triggers a standard password reset email for a user to test 
 * if the newly connected Resend SMTP servers are correctly configured and
 * accepting delivery requests from Supabase without throwing errors.
 * 
 * Usage:
 *   node scripts/test-smtp.js <email>
 */

const fs = require('fs');
const path = require('path');

// Manually parse .env files to read Supabase credentials
function loadEnv() {
  const env = {};
  const envFiles = [
    '.env.production.local',
    '.env.vercel.prod',
    '.env.local',
    '.env'
  ];

  envFiles.forEach(file => {
    const fullPath = path.resolve(__dirname, '..', file);
    if (fs.existsSync(fullPath)) {
      const content = fs.readFileSync(fullPath, 'utf-8');
      content.split(/\r?\n/).forEach(line => {
        const trimmed = line.trim();
        if (!trimmed || trimmed.startsWith('#')) return;
        const index = trimmed.indexOf('=');
        if (index > 0) {
          const key = trimmed.substring(0, index).trim();
          let val = trimmed.substring(index + 1).trim();
          if ((val.startsWith('"') && val.endsWith('"')) || (val.startsWith("'") && val.endsWith("'"))) {
            val = val.slice(1, -1);
          }
          if (!env[key]) {
            env[key] = val;
          }
        }
      });
    }
  });

  return env;
}

const env = loadEnv();
const supabaseUrl = env.NEXT_PUBLIC_SUPABASE_URL;
const supabaseAnonKey = env.NEXT_PUBLIC_SUPABASE_ANON_KEY;

if (!supabaseUrl || !supabaseAnonKey) {
  console.error('\x1b[31mError: NEXT_PUBLIC_SUPABASE_URL or NEXT_PUBLIC_SUPABASE_ANON_KEY was not found.\x1b[0m');
  process.exit(1);
}

let createClient;
try {
  createClient = require('@supabase/supabase-js').createClient;
} catch (e) {
  console.error('\x1b[31mError: @supabase/supabase-js is not installed.\x1b[0m');
  process.exit(1);
}

const supabase = createClient(supabaseUrl, supabaseAnonKey);

const email = process.argv[2] || 'jai220507@gmail.com';
const cleanEmail = email.trim().toLowerCase();

async function main() {
  console.log(`\n\x1b[36m=== GoRentals SMTP Verification Test ===\x1b[0m`);
  console.log(`Initializing Supabase client at: \x1b[33m${supabaseUrl}\x1b[0m`);
  console.log(`Triggering password reset flow for: \x1b[35m${cleanEmail}\x1b[0m...`);
  
  try {
    const origin = 'https://www.gorentls.com';
    const redirectTo = `${origin}/auth/callback?next=${encodeURIComponent('/reset-password')}`;
    
    console.log(`Redirect URL: \x1b[32m${redirectTo}\x1b[0m`);
    
    const startTime = Date.now();
    const { data, error } = await supabase.auth.resetPasswordForEmail(cleanEmail, {
      redirectTo: redirectTo
    });
    const duration = Date.now() - startTime;

    if (error) {
      console.error(`\n\x1b[31m✖ FAILED: Supabase returned an error during email dispatch.\x1b[0m`);
      console.error(`Error Code: ${error.status || 'unknown'}`);
      console.error(`Error Message: ${error.message}`);
      console.error(JSON.stringify(error, null, 2));
      process.exit(1);
    }

    console.log(`\n\x1b[32m✔ SUCCESS: Email dispatch triggered in ${duration}ms!\x1b[0m`);
    console.log(`Supabase Response Data:`, JSON.stringify(data, null, 2));
    console.log(`\n--------------------------------------------------------------------------------`);
    console.log(`💡 SMTP Verification passed at the API level.`);
    console.log(`   The Resend SMTP server accepted the request without throwing internal errors.`);
    console.log(`   Please check the inbox of \x1b[36m${cleanEmail}\x1b[0m (including Spam/Junk) to verify delivery.`);
    console.log(`--------------------------------------------------------------------------------\n`);

  } catch (err) {
    console.error(`\n\x1b[31m✖ Unexpected error occurred:\x1b[0m`);
    console.error(err.stack || err);
    process.exit(1);
  }
}

main();
