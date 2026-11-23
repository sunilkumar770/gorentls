#!/usr/bin/env node

/**
 * scripts/check-legacy-terms.mjs
 *
 * Verifies that legacy non-vehicle category references (e.g., cameras, electronics,
 * drones, laptops, stage_carriage, trade certificate) are absent from the active codebase,
 * subject to the explicit allowlist defined in project governance (G9).
 *
 * Usage: node scripts/check-legacy-terms.mjs
 * Exit code 0 indicates no un-allowlisted references.
 */

import fs from 'fs';
import path from 'path';
import { fileURLToPath } from 'url';

const __filename = fileURLToPath(import.meta.url);
const __dirname = path.dirname(__filename);
const REPO_ROOT = path.resolve(__dirname, '..');

// Banned legacy category and permit terms
const BANNED_TERMS = [
  { id: 'cameras', regex: /\b(cameras|camera)\b/i, isCategoryTerm: true },
  { id: 'electronics', regex: /\b(electronics|electronic)\b/i, isCategoryTerm: true },
  { id: 'drones', regex: /\b(drones|drone)\b/i, isCategoryTerm: true },
  { id: 'laptops', regex: /\b(laptops|laptop)\b/i, isCategoryTerm: true },
  { id: 'stage_carriage', regex: /\b(stage_carriage|stage\s+carriage)\b/i },
  { id: 'trade_certificate', regex: /\b(trade_certificate|trade\s+certificate)\b/i },
];

// Directories to skip completely (caches, build outputs, version control, agent state, docs)
const IGNORED_DIRS = new Set([
  'node_modules',
  '.git',
  '.next',
  '.tmp',
  'target',
  'dist',
  'build',
  '.avo',
  '.agents',
  'docs',
  'reports',
  'graphify-out',
  'perf_profiles',
  'scratch',
]);

// Ignored files (agent state, lockfiles, memory)
const IGNORED_FILES = new Set([
  '.agent_memory.json',
  'package-lock.json',
  'bun.lockb',
]);

// File extensions to scan
const SCANNED_EXTENSIONS = new Set([
  '.ts',
  '.tsx',
  '.js',
  '.mjs',
  '.jsx',
  '.java',
  '.sql',
  '.json',
  '.dart',
]);

// Explicitly allowlisted file paths (normalized with forward slashes)
const ALLOWLISTED_FILES = new Set([
  // Script itself
  'scripts/check-legacy-terms.mjs',

  // Security headers & deployment configs with Permissions-Policy camera=()
  'next.config.ts',
  'next.config.js',
  'next.config.mjs',
  'gorentals-frontend/next.config.ts',
  'gorentals-frontend/next.config.js',
  'gorentals-frontend/next.config.mjs',
  'vercel.json',
  'gorentals-frontend/vercel.json',

  // Middleware & 410 Gone decommissioned route handlers
  'gorentals-frontend/src/middleware.ts',
  'gorentals-frontend/src/app/rent/[category]/route.ts',
  'gorentals-frontend/src/app/rent/[category]/[city]/route.ts',

  // Test suites asserting rejection of decommissioned categories or 410 redirects
  'gorentals-frontend/__tests__/seo/decommissioned-categories-410.test.ts',
  'gorentals-frontend/__tests__/compliance/equipment-marketplace-launch.test.ts',
  'gorentals-frontend/__tests__/validations/vehicleListing.test.ts',
  'gorentals-frontend/__tests__/compliance/api-onboarding.test.ts',
  'gorentals-frontend/__tests__/listing-payload-normalization.test.ts',
  'gorentals-frontend/__tests__/remediation/helpers/testUtils.ts',
  'gorentals-frontend/__tests__/helpers/fixtures.ts',
  'gorentals-frontend/__tests__/compliance/kyc-wizard.test.ts',
  'gorentals-frontend/__tests__/compliance/onboarding-wizard.test.tsx',
  'gorentals-frontend/__tests__/owner-kyc-flow.test.tsx',
  'gorentals-frontend/__tests__/tier1-feature-coverage/listings.test.ts',
  'gorentals-frontend/__tests__/tier4-real-world-scenarios/complete-p2p-lifecycle.test.ts',
  'gorentals-frontend/__tests__/remediation/tier1-feature-coverage/f3-stores-skeleton.test.ts',
  'gorentals-frontend/__tests__/remediation/tier2-boundary-corner-cases/f3-stores-boundaries.test.ts',
  'gorentals-frontend/__tests__/remediation/tier3-cross-feature-combinations/pairwise-interactions.test.ts',
  'gorentals-frontend/__tests__/remediation/tier4-real-world-scenarios/workloads.test.ts',
  'gorentals-frontend/__tests__/remediation/tier4-remediation-scenarios.test.ts',

  // Migration scripts and staging harnesses
  'scripts/test_step_e_staging_archive.js',
  'scripts/test_m1_independent_adversarial_retest.mjs',
  'scripts/test_db_security_authenticated.js',
  'smoke-test-escrow.ps1',
]);

// Allowlisted directory prefixes (e.g. historical database migrations, test suites)
const ALLOWLISTED_DIR_PREFIXES = [
  'supabase/migrations/',
  'GORENTALS/src/main/resources/db/migration/',
  'gorentals-frontend/__tests__/',
  'gorentals-frontend/tests/',
];

// Specific in-file pattern allowlists (e.g. icons, Bangalore locality, Permissions-Policy, mobile camera hardware)
function isAllowlistedLine(relPath, line, termId) {
  // Electronic City Bangalore locality
  if (line.includes('Electronic City')) return true;

  // Permissions-Policy camera=()
  if (line.includes('camera=()') || line.includes('camera=self') || line.includes('camera=*')) return true;

  // Mobile app device camera hardware for 4-corner vehicle inspection photos (React Native & Flutter)
  if ((relPath.startsWith('mobile/') || relPath.startsWith('mobile_flutter/')) && termId === 'cameras') {
    return true;
  }

  // Lucide / React Native Camera icon imports or JSX elements (not rental category)
  if (
    line.includes('Camera') &&
    (line.includes('lucide-react') ||
     line.includes('<Camera') ||
     line.includes('Camera,') ||
     line.includes('Camera }') ||
     line.includes('cameraSlot'))
  ) {
    return true;
  }

  // Camera capture / file picker input in forms
  if (line.includes('capture="environment"') || line.includes('image/*') || line.includes('camera-input')) {
    return true;
  }

  // Mobile test harnesses asserting camera hardware capture
  if (
    relPath.includes('test_m') ||
    relPath.includes('challenger') ||
    relPath.startsWith('scripts/test_')
  ) {
    if (termId === 'cameras') {
      return true;
    }
  }

  return false;
}

function scanDirectory(dir, violations, stats) {
  const entries = fs.readdirSync(dir, { withFileTypes: true });

  for (const entry of entries) {
    const fullPath = path.join(dir, entry.name);
    const relPath = path.relative(REPO_ROOT, fullPath).replace(/\\/g, '/');

    if (entry.isDirectory()) {
      if (IGNORED_DIRS.has(entry.name)) {
        continue;
      }
      scanDirectory(fullPath, violations, stats);
    } else if (entry.isFile()) {
      if (IGNORED_FILES.has(entry.name)) {
        continue;
      }

      const ext = path.extname(entry.name).toLowerCase();
      if (!SCANNED_EXTENSIONS.has(ext)) {
        continue;
      }

      // Check if file is in allowlist
      if (ALLOWLISTED_FILES.has(relPath)) {
        stats.allowlistedFiles++;
        continue;
      }

      // Check directory prefixes
      if (ALLOWLISTED_DIR_PREFIXES.some((prefix) => relPath.startsWith(prefix))) {
        stats.allowlistedFiles++;
        continue;
      }

      // Check markdown / doc files
      if (ext === '.md' || relPath.endsWith('.json') && relPath.includes('memory/')) {
        stats.allowlistedFiles++;
        continue;
      }

      stats.scannedFiles++;
      const content = fs.readFileSync(fullPath, 'utf8');
      const lines = content.split('\n');

      for (let i = 0; i < lines.length; i++) {
        const line = lines[i];

        // Check each banned term
        for (const term of BANNED_TERMS) {
          if (term.regex.test(line)) {
            if (isAllowlistedLine(relPath, line, term.id)) {
              continue;
            }

            violations.push({
              file: relPath,
              line: i + 1,
              term: term.id,
              text: line.trim(),
            });
          }
        }
      }
    }
  }
}

function main() {
  console.log('====================================================');
  console.log(' GoRentls Legacy Term & Decommissioned Scanner (G9) ');
  console.log('====================================================');
  console.log(`Repository root: ${REPO_ROOT}\n`);

  const violations = [];
  const stats = { scannedFiles: 0, allowlistedFiles: 0 };

  scanDirectory(REPO_ROOT, violations, stats);

  console.log(`Scanned files:     ${stats.scannedFiles}`);
  console.log(`Allowlisted files: ${stats.allowlistedFiles}`);
  console.log(`Violations found:  ${violations.length}\n`);

  if (violations.length > 0) {
    console.error('FAIL: Found un-allowlisted references to legacy categories/terms:\n');
    for (const v of violations) {
      console.error(`  - ${v.file}:${v.line} [${v.term}]`);
      console.error(`    ${v.text}\n`);
    }
    process.exit(1);
  }

  console.log('PASS: 0 legacy non-vehicle category violations found across codebase.');
  process.exit(0);
}

main();
