import fs from 'node:fs';
import { FRONTEND_SRC, walkFiles, relPath, lineNumberAt, readMigrations, finding } from './_utils.mjs';

const SENSITIVE_BUCKET_RE = /(?:kyc|compliance|evidence|invoice|dispute|document)/i;

export default async function scanStorageRlsAndMime() {
  const findings = [];
  const migrations = readMigrations();
  const buckets = new Map(); // bucketId -> { isPublic, rel, line }
  const activeStoragePolicies = new Map();

  for (const m of migrations) {
    const sql = m.content;

    // Parse multi-row INSERT INTO storage.buckets (...) VALUES (...), (...);
    for (const stmt of sql.matchAll(/INSERT\s+INTO\s+storage\.buckets[\s\S]*?VALUES\s*([\s\S]*?);/gi)) {
      const line = lineNumberAt(sql, stmt.index);
      const valuesBlock = stmt[1];
      for (const tuple of valuesBlock.matchAll(/\(\s*'([a-zA-Z0-9_-]+)'([\s\S]*?)\)/g)) {
        const id = tuple[1];
        const rest = tuple[2];
        const isPublic = /,\s*true\b/i.test(rest) && !/,\s*false\b/i.test(rest.split(',').slice(0, 3).join(','));
        buckets.set(id, { isPublic, rel: m.rel, line });
      }
    }

    // Track chronological UPDATE storage.buckets SET public = true/false ... WHERE id = '...'
    for (const upd of sql.matchAll(/UPDATE\s+storage\.buckets\s+SET([\s\S]*?)WHERE\s+id\s*=\s*'([a-zA-Z0-9_-]+)'/gi)) {
      const id = upd[2];
      const setClause = upd[1];
      const existing = buckets.get(id) || { isPublic: false, rel: m.rel, line: lineNumberAt(sql, upd.index) };
      if (/\bpublic\s*=\s*false\b/i.test(setClause)) existing.isPublic = false;
      else if (/\bpublic\s*=\s*true\b/i.test(setClause)) existing.isPublic = true;
      existing.rel = m.rel;
      existing.line = lineNumberAt(sql, upd.index);
      buckets.set(id, existing);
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

  for (const [id, info] of buckets.entries()) {
    if (info.isPublic && SENSITIVE_BUCKET_RE.test(id)) {
      findings.push(
        finding('P0', 'STORAGE_SENSITIVE_PUBLIC_BUCKET', info.rel, info.line, `Sensitive storage bucket "${id}" is marked public = true`)
      );
    }
  }

  for (const pol of activeStoragePolicies.values()) {
    const wcMatch = pol.body.match(/WITH\s+CHECK\s*\(([\s\S]*)\)$/i);
    if (wcMatch) {
      const wc = wcMatch[1];
      if (/\bOR\s+owner\s*=\s*\(?\s*(?:SELECT\s+)?auth\.uid\(\)/i.test(wc) || /\bauth\.uid\(\)\s*=\s*owner\b/i.test(wc)) {
        findings.push(
          finding('P0', 'STORAGE_UNCONSTRAINED_WITH_CHECK', pol.rel, pol.line, 'storage.objects WITH CHECK allows unconstrained owner = auth.uid() (folder path rewrite bypass)')
        );
      }
      if (/^\s*true\s*$/i.test(wc.trim())) {
        findings.push(
          finding('P0', 'STORAGE_UNRESTRICTED_WITH_CHECK_TRUE', pol.rel, pol.line, 'storage.objects policy has unrestricted WITH CHECK (true)')
        );
      }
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
