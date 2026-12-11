#!/usr/bin/env node
import fs from 'node:fs';
import path from 'node:path';

const FRONTEND_DIR = path.resolve(process.cwd(), 'gorentals-frontend');
const TARGET_ROOT = fs.existsSync(FRONTEND_DIR) ? FRONTEND_DIR : process.cwd();
const IGNORE_DIRS = new Set(['node_modules', '.next', 'dist', 'coverage', 'tests']);
const TEST_FILE_RE = /\.(test|spec)\.(ts|tsx)$/;

const UTC_DRIFT_RE = /Date\.now\(\)[^;\n]*\.toISOString\(\)\.(?:split\(['"]T['"]\)\[0\]|slice\(0,\s*10\))/;
const GLOBAL_FETCH_RE = /\b(?:global|globalThis)\.fetch\s*=/;
const DIRECT_ENV_RE = /\bprocess\.env\.[A-Z0-9_]+\s*=/;
const NEAR_DATE_RE = /['"](202[6-9]-\d{2}-\d{2})['"]/;

function walk(dir, acc = []) {
  for (const entry of fs.readdirSync(dir, { withFileTypes: true })) {
    if (IGNORE_DIRS.has(entry.name)) continue;
    const full = path.join(dir, entry.name);
    if (entry.isDirectory()) walk(full, acc);
    else if (TEST_FILE_RE.test(entry.name)) acc.push(full);
  }
  return acc;
}

const files = walk(TARGET_ROOT);
const errors = [];

for (const file of files) {
  const rel = path.relative(TARGET_ROOT, file).replace(/\\/g, '/');
  const content = fs.readFileSync(file, 'utf8');
  const lines = content.split(/\r?\n/);
  const hasFakeClock = content.includes('setSystemTime');

  lines.forEach((line, idx) => {
    const lineNo = idx + 1;
    if (line.includes('audit-harness-ignore')) return;

    if (UTC_DRIFT_RE.test(line)) {
      errors.push(`[UTC-DRIFT] ${rel}:${lineNo} — Use futureISTDate() instead of Date.now().toISOString().`);
    }
    if (GLOBAL_FETCH_RE.test(line)) {
      errors.push(`[GLOBAL-LEAK] ${rel}:${lineNo} — Use vi.stubGlobal('fetch', ...) instead of global.fetch =.`);
    }
    if (DIRECT_ENV_RE.test(line)) {
      errors.push(`[ENV-LEAK] ${rel}:${lineNo} — Use vi.stubEnv('KEY', 'VAL') instead of direct process.env assignment.`);
    }
    if (!hasFakeClock && NEAR_DATE_RE.test(line) && !line.includes('audit-date-safe')) {
      if (/(startDate|endDate|targetDay|from_date|to_date|start_date|end_date)/.test(line)) {
        errors.push(`[DATE-BOMB] ${rel}:${lineNo} — Hardcoded booking/calendar date without vi.setSystemTime. Use futureISTDate() or annotate '// audit-date-safe: <reason>'.`);
      }
    }
  });
}

if (errors.length > 0) {
  console.error(`\n❌ Test Harness Audit Failed (${errors.length} issue${errors.length === 1 ? '' : 's'}):\n`);
  for (const err of errors) console.error(`  - ${err}`);
  process.exit(1);
}
console.log(`✅ Test Harness Audit Passed across ${files.length} test files.`);
