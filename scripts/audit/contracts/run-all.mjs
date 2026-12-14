#!/usr/bin/env node
import fs from 'node:fs';
import path from 'node:path';
import { FRONTEND_SRC, REPO_ROOT, readMigrations, walkFiles } from './_utils.mjs';

import scanSchema from './01-schema-and-onconflict.mjs';
import scanRpcSql from './02-rpc-and-sql-safety.mjs';
import scanMiddleware from './03-middleware-and-api-rbac.mjs';
import scanStorage from './04-storage-rls-and-mime.mjs';
import scanErrors from './05-error-swallowing-and-json.mjs';
import scanRoutes from './06-routes-links-and-dead-ui.mjs';
import scanStateMachine from './07-status-and-state-machine.mjs';
import scanHydrationPerf from './08-hydration-and-perf.mjs';

const SCANNERS = [
  ['01-schema-and-onconflict', scanSchema],
  ['02-rpc-and-sql-safety', scanRpcSql],
  ['03-middleware-and-api-rbac', scanMiddleware],
  ['04-storage-rls-and-mime', scanStorage],
  ['05-error-swallowing-and-json', scanErrors],
  ['06-routes-links-and-dead-ui', scanRoutes],
  ['07-status-and-state-machine', scanStateMachine],
  ['08-hydration-and-perf', scanHydrationPerf],
];

const SEV_ORDER = { P0: 0, P1: 1, P2: 2 };
const strict = process.argv.includes('--strict');
const noWrite = process.argv.includes('--no-write');
const start = Date.now();

const migrations = readMigrations();
const scannedFiles = walkFiles(FRONTEND_SRC);
if (migrations.length === 0 || scannedFiles.length === 0) {
  console.error(
    `[audit:contracts] Refusing silent pass: migrations=${migrations.length}, scannedFiles=${scannedFiles.length}`
  );
  process.exit(1);
}

const allFindings = [];
for (const [name, fn] of SCANNERS) {
  const items = await fn();
  console.log(`[${name}] ${items.length} finding(s)`);
  for (const item of items) {
    allFindings.push({ scanner: name, ...item });
  }
}

allFindings.sort((a, b) => (SEV_ORDER[a.severity] ?? 9) - (SEV_ORDER[b.severity] ?? 9));

const counts = { P0: 0, P1: 0, P2: 0 };
for (const f of allFindings) counts[f.severity] = (counts[f.severity] || 0) + 1;

const reportPath = path.join(REPO_ROOT, 'scripts', 'audit', 'contracts', 'audit-report.json');
if (!noWrite) {
  fs.writeFileSync(
    reportPath,
    JSON.stringify(
      {
        generatedAt: new Date().toISOString(),
        durationMs: Date.now() - start,
        migrationsCount: migrations.length,
        scannedFilesCount: scannedFiles.length,
        counts,
        findings: allFindings,
      },
      null,
      2
    )
  );
}

console.log('\n=== GoRentls Automated Cross-Layer Contract Audit ===');
console.log(
  `Elapsed: ${Date.now() - start}ms | Files: ${scannedFiles.length} | Migrations: ${migrations.length} | P0: ${counts.P0} | P1: ${counts.P1} | P2: ${counts.P2}`
);
for (const f of allFindings) {
  console.log(`[${f.severity}] (${f.rule}) ${f.file}:${f.line} — ${f.message}`);
}
if (!noWrite) {
  console.log(`\nFull JSON report written to: ${reportPath}`);
}

if (counts.P0 > 0 || (strict && counts.P1 > 0)) {
  process.exit(1);
}
