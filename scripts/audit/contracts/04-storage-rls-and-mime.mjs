import fs from 'node:fs';
import { FRONTEND_SRC, walkFiles, relPath, lineNumberAt, readMigrations, finding } from './_utils.mjs';

export default async function scanStorageRlsAndMime() {
  const findings = [];
  const migrations = readMigrations();
  const buckets = new Set();

  const activeStoragePolicies = new Map();

  for (const m of migrations) {
    const sql = m.content;
    for (const b of sql.matchAll(/INSERT\s+INTO\s+storage\.buckets[\s\S]*?VALUES\s*\(\s*'([a-zA-Z0-9_-]+)'/gi)) {
      buckets.add(b[1]);
    }
    for (const drop of sql.matchAll(/DROP\s+POLICY\s+(?:IF\s+EXISTS\s+)?["']([^"']+)["']\s+ON\s+storage\.objects/gi)) {
      activeStoragePolicies.delete(drop[1].toLowerCase());
    }
    for (const pol of sql.matchAll(/CREATE\s+POLICY\s+["']([^"']+)["']\s+ON\s+storage\.objects([\s\S]*?);/gi)) {
      activeStoragePolicies.set(pol[1].toLowerCase(), {
        rel: m.rel,
        line: lineNumberAt(sql, pol.index),
        body: pol[2],
      });
    }
  }

  // Flag unconstrained OR owner = (SELECT auth.uid()) inside WITH CHECK on currently active storage.objects policies
  for (const pol of activeStoragePolicies.values()) {
    const wcMatch = pol.body.match(/WITH\s+CHECK\s*\(([\s\S]*)\)$/i);
    if (wcMatch && /\bOR\s+owner\s*=\s*\(?\s*SELECT\s+auth\.uid\(\)/i.test(wcMatch[1])) {
      findings.push(
        finding('P0', 'STORAGE_UNCONSTRAINED_WITH_CHECK', pol.rel, pol.line, 'storage.objects WITH CHECK allows unconstrained OR owner = auth.uid() (folder path rewrite bypass)')
      );
    }
  }

  for (const file of walkFiles(FRONTEND_SRC)) {
    const content = fs.readFileSync(file, 'utf8');
    const rel = relPath(file);
    for (const match of content.matchAll(/\.storage\.from\(\s*['"`]([a-zA-Z0-9_-]+)['"`]\s*\)/g)) {
      const bucket = match[1];
      if (!buckets.has(bucket)) {
        findings.push(finding('P0', 'STORAGE_UNKNOWN_BUCKET', rel, lineNumberAt(content, match.index), `Storage bucket "${bucket}" not created in supabase/migrations/*.sql`, match[0]));
      }
    }
  }

  return findings;
}
