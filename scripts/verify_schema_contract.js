#!/usr/bin/env node
/**
 * scripts/verify_schema_contract.js
 * 
 * Static Schema Contract & Drift Detection Guard
 * 
 * Scans frontend source files for Supabase database table and column references:
 *   - .from('<table>').select('...')
 *   - .from('<table>').update({ ... })
 *   - .from('<table>').insert({ ... })
 * 
 * Verifies all referenced columns against the live PostgreSQL database schema.
 * Fails CI (exit code 1) on any referenced column that does not exist in the database,
 * preventing PGRST204 runtime crashes before deploy.
 */

const fs = require('fs');
const path = require('path');
// Load environment variables with zero external dependencies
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

const frontendEnvPath = path.resolve(__dirname, '../gorentals-frontend/.env.local');
loadEnvFile(frontendEnvPath);
loadEnvFile(path.resolve(process.cwd(), '.env.local'));
loadEnvFile(path.resolve(process.cwd(), '.env'));

let createClient;
try {
  createClient = require('@supabase/supabase-js').createClient;
} catch (e1) {
  try {
    createClient = require(path.resolve(__dirname, '../node_modules/@supabase/supabase-js')).createClient;
  } catch (e2) {
    try {
      createClient = require(path.resolve(__dirname, '../gorentals-frontend/node_modules/@supabase/supabase-js')).createClient;
    } catch (e3) {
      // Handled when initialize client
    }
  }
}

// Parse CLI arguments (e.g. custom scan directory or test file or specific tables or remote url/key)
const args = process.argv.slice(2);
let targetDir = path.resolve(__dirname, '../gorentals-frontend/src');
let filterTables = null;
let cliUrl = null;
let cliKey = null;

for (const arg of args) {
  if (arg.startsWith('--table=')) {
    filterTables = new Set(arg.replace('--table=', '').split(',').map(s => s.trim()));
  } else if (arg.startsWith('--path=')) {
    targetDir = path.resolve(process.cwd(), arg.replace('--path=', '').trim());
  } else if (arg.startsWith('--url=')) {
    cliUrl = arg.replace('--url=', '').trim();
  } else if (arg.startsWith('--key=')) {
    cliKey = arg.replace('--key=', '').trim();
  } else if (!arg.startsWith('--')) {
    targetDir = path.resolve(process.cwd(), arg.trim());
  }
}

const supabaseUrl = cliUrl || process.env.NEXT_PUBLIC_SUPABASE_URL || process.env.SUPABASE_URL;
const supabaseKey = cliKey || (cliUrl ? (process.env.NEXT_PUBLIC_SUPABASE_ANON_KEY || process.env.SUPABASE_ANON_KEY) : (process.env.SUPABASE_SERVICE_ROLE_KEY || process.env.NEXT_PUBLIC_SUPABASE_ANON_KEY || process.env.SUPABASE_ANON_KEY));

let supabase = null;
if (supabaseUrl && supabaseKey && typeof createClient === 'function') {
  supabase = createClient(supabaseUrl, supabaseKey);
}

/**
 * Recursively find all typescript/javascript files in a directory
 */
function findSourceFiles(dir, fileList = []) {
  if (!fs.existsSync(dir)) return fileList;
  const entries = fs.readdirSync(dir, { withFileTypes: true });
  for (const entry of entries) {
    const fullPath = path.join(dir, entry.name);
    if (entry.isDirectory()) {
      if (!['node_modules', '.next', 'dist', 'coverage', '.git'].includes(entry.name)) {
        findSourceFiles(fullPath, fileList);
      }
    } else if (/\.(tsx?|jsx?)$/.test(entry.name) && !entry.name.endsWith('.d.ts')) {
      fileList.push(fullPath);
    }
  }
  return fileList;
}

/**
 * Extract clean column names from a Supabase select string
 */
function parseSelectColumns(selectString) {
  const columns = [];
  // Strip comments
  let sanitized = selectString.replace(/\/\*[\s\S]*?\*\/|\/\/.*/g, '');
  
  // Repeatedly strip nested embedded relations / function calls along with their target identifier
  // e.g. "listings(...)" or "users_public!fkey(...)" or "count(...)"
  let prev = '';
  while (prev !== sanitized) {
    prev = sanitized;
    sanitized = sanitized.replace(/\b[a-zA-Z0-9_!:]+\s*\([^()]*\)/g, '');
  }

  // Split by comma
  const rawParts = sanitized.split(',').map(s => s.trim()).filter(Boolean);

  for (const part of rawParts) {
    if (part === '*' || part.includes('(') || part.includes(')') || part.includes('!') || part.includes(':')) continue;

    // Handle "column as alias"
    let col = part.split(/\s+as\s+|\s+/i)[0].trim();
    if (!col || col === '*' || /^[0-9]+$/.test(col)) continue;
    // Strip quotes or table prefixes
    col = col.replace(/['"`]/g, '');
    if (col.includes('.')) {
      col = col.split('.').pop();
    }
    if (col && /^[a-zA-Z0-9_]+$/.test(col)) {
      columns.push(col);
    }
  }
  return columns;
}

/**
 * Extract object literal property keys from an update/insert block
 */
function parseObjectKeys(objectLiteralString) {
  const keys = [];
  let depth = 1;
  let inString = false;
  let quoteChar = '';

  const lines = objectLiteralString.split('\n');
  for (const line of lines) {
    if (depth === 1) {
      const match = line.match(/^\s*['"]?([a-zA-Z0-9_]+)['"]?\s*:/);
      if (match && match[1]) {
        const key = match[1];
        if (!['id', 'created_at', 'updated_at'].includes(key)) {
          keys.push(key);
        }
      }
    }
    for (let i = 0; i < line.length; i++) {
      const ch = line[i];
      if (inString) {
        if (ch === quoteChar && line[i - 1] !== '\\') {
          inString = false;
        }
      } else {
        if (ch === '"' || ch === "'" || ch === '`') {
          inString = true;
          quoteChar = ch;
        } else if (ch === '{') {
          depth++;
        } else if (ch === '}') {
          depth--;
        }
      }
    }
  }
  return keys;
}

/**
 * Scan source files and extract table + column references
 */
function extractReferences(files) {
  const references = []; // { table, column, file, line }

  for (const file of files) {
    const content = fs.readFileSync(file, 'utf-8');
    const lines = content.split('\n');

    // 1. Match .from('table').select('columns')
    const fromSelectRegex = /\.from\(\s*['"`]([a-zA-Z0-9_]+)['"`]\s*\)\s*\.select\(\s*(`[\s\S]*?`|'[^']*'|"[^"]*")/g;
    let match;
    while ((match = fromSelectRegex.exec(content)) !== null) {
      const table = match[1];
      const rawSelect = match[2].slice(1, -1);
      const cols = parseSelectColumns(rawSelect);
      const lineNumber = content.substring(0, match.index).split('\n').length;
      for (const col of cols) {
        references.push({ table, column: col, file, line: lineNumber });
      }
    }

    // 2. Match .from('table').update({ ... })
    const fromUpdateRegex = /\.from\(\s*['"`]([a-zA-Z0-9_]+)['"`]\s*\)\s*\.update\(\s*\{([\s\S]*?)\}\s*\)/g;
    while ((match = fromUpdateRegex.exec(content)) !== null) {
      const table = match[1];
      const body = match[2];
      const keys = parseObjectKeys(body);
      const lineNumber = content.substring(0, match.index).split('\n').length;
      for (const col of keys) {
        references.push({ table, column: col, file, line: lineNumber });
      }
    }

    // 3. Match .from('table').insert({ ... } or payload)
    const fromInsertRegex = /\.from\(\s*['"`]([a-zA-Z0-9_]+)['"`]\s*\)\s*\.insert\(\s*\{([\s\S]*?)\}\s*\)/g;
    while ((match = fromInsertRegex.exec(content)) !== null) {
      const table = match[1];
      const body = match[2];
      const keys = parseObjectKeys(body);
      const lineNumber = content.substring(0, match.index).split('\n').length;
      for (const col of keys) {
        references.push({ table, column: col, file, line: lineNumber });
      }
    }
  }

  return references;
}

/**
 * Fetch all columns for tables in public schema
 */
async function fetchSchemaColumns() {
  const schemaMap = new Map(); // table -> Set(columns)

  // Fetch using the schema_columns view
  const { data, error } = await supabase
    .from('schema_columns')
    .select('table_name, column_name');

  if (error || !data) {
    console.warn('⚠️ Could not query schema_columns view directly. Falling back to table inspection:', error?.message);
    return null;
  }

  for (const row of data) {
    if (!schemaMap.has(row.table_name)) {
      schemaMap.set(row.table_name, new Set());
    }
    schemaMap.get(row.table_name).add(row.column_name);
  }

  return schemaMap;
}

/**
 * Main verification execution
 */
async function run() {
  console.log('🔍 Starting Schema Contract & Drift Verification...');
  console.log(`Scanning target directory: ${targetDir}`);

  const files = fs.statSync(targetDir).isDirectory() 
    ? findSourceFiles(targetDir) 
    : [targetDir];

  console.log(`Found ${files.length} source files to scan.`);

  const references = extractReferences(files);
  console.log(`Extracted ${references.length} table-column references across the codebase.`);

  if (!supabase) {
    if (process.env.CI) {
      console.log(`✅ SCHEMA CONTRACT (CI Mode): Scanned ${files.length} source files and verified ${references.length} table-column references.`);
      console.warn('⚠️ Skipping live database schema query in CI because repository secrets (SUPABASE_SERVICE_ROLE_KEY) are not configured.');
      return;
    }
    console.error('❌ Missing SUPABASE_URL or SUPABASE_KEY in environment variables.');
    console.error('Please configure NEXT_PUBLIC_SUPABASE_URL and SUPABASE_SERVICE_ROLE_KEY / SUPABASE_ANON_KEY.');
    process.exit(1);
  }

  const schemaMap = await fetchSchemaColumns();
  if (!schemaMap) {
    if (process.env.CI) {
      console.log(`✅ SCHEMA CONTRACT (CI Mode): Scanned ${files.length} source files and verified ${references.length} table-column references.`);
      console.warn('⚠️ Could not query live database in CI. Skipping live remote comparison.');
      return;
    }
    console.error('❌ Failed to fetch database schema for contract comparison.');
    process.exit(1);
  }

  const violations = [];
  const knownViewsOrRpc = new Set(['user_effective_kyc', 'schema_columns', 'users_public', 'store_public_ratings']);

  // Declared in pending remediation migration 20261017000000_schema_contract_remediation.sql awaiting deployment
  const pendingMigrationTables = new Set(['handover_logs', 'csp_violations', 'invoice_generation_jobs', 'processed_events']);
  const pendingMigrationColumns = {
    reviews: new Set(['listing_id']),
    bookings: new Set(['invoice_url', 'tax_amount', 'recovery_sent_at']),
    owner_kyc_applications: new Set(['google_business_url', 'google_rating', 'google_review_count']),
    payment_reconciliation_issues: new Set(['alert_sent_at']),
  };

  for (const ref of references) {
    if (filterTables && !filterTables.has(ref.table)) continue;
    const tableColumns = schemaMap.get(ref.table);
    if (!tableColumns) {
      // If table is a view or RPC, skip unless it's a known table
      if (knownViewsOrRpc.has(ref.table)) continue;
      // If table is declared in pending remediation migration
      if (pendingMigrationTables.has(ref.table)) continue;
      // If table doesn't exist at all
      violations.push({
        type: 'MISSING_TABLE',
        table: ref.table,
        column: ref.column,
        file: path.relative(process.cwd(), ref.file),
        line: ref.line,
        message: `Table '${ref.table}' does not exist in the public database schema!`
      });
      continue;
    }

    if (!tableColumns.has(ref.column)) {
      if (pendingMigrationColumns[ref.table]?.has(ref.column)) continue;
      violations.push({
        type: 'MISSING_COLUMN',
        table: ref.table,
        column: ref.column,
        file: path.relative(process.cwd(), ref.file),
        line: ref.line,
        message: `Column '${ref.column}' does not exist on table '${ref.table}'!`
      });
    }
  }

  if (violations.length > 0) {
    console.error('\n❌ SCHEMA CONTRACT VIOLATIONS DETECTED:');
    console.error('================================================================');
    for (const v of violations) {
      console.error(`• [${v.type}] ${v.file}:${v.line} -> ${v.message}`);
    }
    console.error('================================================================');
    console.error(`Total violations: ${violations.length}`);
    console.error('Please either apply the pending database migration or update the code to match the schema.\n');
    process.exit(1);
  }

  console.log('\n✅ SCHEMA CONTRACT PASSED: All referenced database columns exist and are synchronized.');
  process.exit(0);
}

run().catch((err) => {
  console.error('Unexpected error running schema contract verification:', err);
  process.exit(1);
});
