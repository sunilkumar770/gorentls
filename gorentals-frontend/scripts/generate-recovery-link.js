/**
 * GoRentals - Local Developer Password Recovery Link Generator
 * 
 * This tool allows you to safely generate a PKCE-compliant password reset
 * or magic login link for any email address using the local service role key.
 * This completely bypasses the SMTP mail server rate limits and deliverability failures.
 * 
 * Usage:
 *   node scripts/generate-recovery-link.js <email> [reset|login]
 */

const fs = require('fs');
const path = require('path');

// 1. Manually parse .env files to read Supabase credentials without external dependencies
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
const supabaseServiceKey = env.SUPABASE_SERVICE_ROLE_KEY;

if (!supabaseUrl) {
  console.error('\x1b[31mError: NEXT_PUBLIC_SUPABASE_URL was not found in your environment files.\x1b[0m');
  process.exit(1);
}

if (!supabaseServiceKey) {
  console.error('\x1b[31mError: SUPABASE_SERVICE_ROLE_KEY was not found in your environment files.\x1b[0m');
  console.error('Please make sure you have the Service Role Key defined to generate admin recovery links.');
  process.exit(1);
}

// 2. Initialize Supabase Admin Client
// We require the client package from node_modules dynamically
let createClient;
try {
  createClient = require('@supabase/supabase-js').createClient;
} catch (e) {
  console.error('\x1b[31mError: @supabase/supabase-js is not installed in gorentals-frontend.\x1b[0m');
  console.error('Please run "npm install" first.');
  process.exit(1);
}

const supabase = createClient(supabaseUrl, supabaseServiceKey, {
  auth: {
    autoRefreshToken: false,
    persistSession: false
  }
});

// 3. Process Command Line Arguments
const args = process.argv.slice(2);
const email = args[0];
const type = args[1] || 'reset'; // 'reset' or 'login'

if (!email) {
  console.log('\n\x1b[36m=== GoRentals Admin Recovery Link Generator ===\x1b[0m');
  console.log('Generates a functional password recovery or magic login link directly from Supabase.');
  console.log('\nUsage:');
  console.log('  node scripts/generate-recovery-link.js <email> [reset|login]');
  console.log('\nExamples:');
  console.log('  node scripts/generate-recovery-link.js admin@gorentls.com reset');
  console.log('  node scripts/generate-recovery-link.js client@gmail.com login\n');
  process.exit(0);
}

const cleanEmail = email.trim().toLowerCase();

async function main() {
  console.log(`\nGenerating \x1b[32m${type}\x1b[0m link for: \x1b[36m${cleanEmail}\x1b[0m...`);
  
  // Custom domains mapping
  const origin = 'https://www.gorentls.com'; 

  try {
    if (type === 'reset') {
      const redirectTo = `${origin}/auth/callback?next=${encodeURIComponent('/reset-password')}`;
      
      const { data, error } = await supabase.auth.admin.generateLink({
        type: 'recovery',
        email: cleanEmail,
        options: {
          redirectTo: redirectTo
        }
      });

      if (error) throw error;

      const link = data.properties?.action_link;
      if (!link) {
        throw new Error('Supabase did not return an action_link property.');
      }

      console.log('\n\x1b[32m✔ SUCCESS: Recovery link generated successfully!\x1b[0m');
      console.log('\n--------------------------------------------------------------------------------');
      console.log(`\x1b[33m${link}\x1b[0m`);
      console.log('--------------------------------------------------------------------------------\n');
      console.log('💡 Copy and paste this link in your browser to reset the password for this user instantly.');
      console.log('Note: This link is single-use and will expire in 15 minutes.\n');

    } else if (type === 'login') {
      const redirectTo = `${origin}/auth/callback`;
      
      const { data, error } = await supabase.auth.admin.generateLink({
        type: 'magiclink',
        email: cleanEmail,
        options: {
          redirectTo: redirectTo
        }
      });

      if (error) throw error;

      const link = data.properties?.action_link;
      if (!link) {
        throw new Error('Supabase did not return an action_link property.');
      }

      console.log('\n\x1b[32m✔ SUCCESS: Magic login link generated successfully!\x1b[0m');
      console.log('\n--------------------------------------------------------------------------------');
      console.log(`\x1b[33m${link}\x1b[0m`);
      console.log('--------------------------------------------------------------------------------\n');
      console.log('💡 Copy and paste this link in your browser to sign in as this user instantly.\n');
    } else {
      console.error(`\x1b[31mError: Unknown link type "${type}". Use "reset" or "login".\x1b[0m`);
    }
  } catch (error) {
    console.error('\n\x1b[31m✖ FAILED to generate link:\x1b[0m');
    console.error(error.message || error);
    console.log();
  }
}

main();
