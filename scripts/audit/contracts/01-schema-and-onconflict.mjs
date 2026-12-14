import fs from 'node:fs';
import { FRONTEND_SRC, walkFiles, relPath, lineNumberAt, readMigrations, finding } from './_utils.mjs';

export default async function scanSchemaAndOnConflict() {
  const findings = [];
  const migrations = readMigrations();

  const tables = new Set();
  const views = new Set();
  const uniqueColsByTable = new Map(); // table -> Set<colExpr>
  const revokedFromAnon = new Set();

  const addUnique = (table, colsRaw) => {
    const t = table.toLowerCase();
    if (!uniqueColsByTable.has(t)) uniqueColsByTable.set(t, new Set());
    const norm = colsRaw.replace(/["`\s]/g, '').toLowerCase();
    uniqueColsByTable.get(t).add(norm);
  };

  for (const m of migrations) {
    const sql = m.content;
    for (const match of sql.matchAll(/CREATE\s+TABLE\s+(?:IF\s+NOT\s+EXISTS\s+)?(?:public\.)?"?([a-zA-Z0-9_]+)"?\s*\(([\s\S]*?)\);/gi)) {
      const t = match[1].toLowerCase();
      tables.add(t);
      const body = match[2];
      // Primary key & UNIQUE constraints inside CREATE TABLE
      for (const pk of body.matchAll(/([a-zA-Z0-9_]+)\s+[^,\n]*\b(?:PRIMARY\s+KEY|UNIQUE)\b/gi)) {
        addUnique(t, pk[1]);
      }
      for (const uq of body.matchAll(/(?:PRIMARY\s+KEY|UNIQUE)\s*\(([^)]+)\)/gi)) {
        addUnique(t, uq[1]);
      }
    }
    for (const match of sql.matchAll(/CREATE\s+(?:OR\s+REPLACE\s+)?(?:MATERIALIZED\s+)?VIEW\s+(?:public\.)?"?([a-zA-Z0-9_]+)"?/gi)) {
      views.add(match[1].toLowerCase());
    }
    for (const match of sql.matchAll(/ALTER\s+TABLE\s+(?:IF\s+EXISTS\s+)?(?:ONLY\s+)?(?:public\.)?"?([a-zA-Z0-9_]+)"?[\s\S]*?ADD\s+(?:CONSTRAINT\s+\S+\s+)?UNIQUE\s*\(([^)]+)\)/gi)) {
      addUnique(match[1], match[2]);
    }
    for (const match of sql.matchAll(/CREATE\s+UNIQUE\s+INDEX\s+(?:IF\s+NOT\s+EXISTS\s+)?\S+\s+ON\s+(?:public\.)?"?([a-zA-Z0-9_]+)"?\s*(?:USING\s+\w+\s*)?\(([^)]+)\)/gi)) {
      addUnique(match[1], match[2]);
    }
    for (const match of sql.matchAll(/REVOKE\s+(?:ALL|SELECT)[\s\S]*?ON\s+(?:TABLE\s+)?(?:public\.)?"?([a-zA-Z0-9_]+)"?\s+FROM\s+[^;]*\banon\b/gi)) {
      revokedFromAnon.add(match[1].toLowerCase());
    }
    for (const match of sql.matchAll(/GRANT\s+(?:ALL|SELECT)[\s\S]*?ON\s+(?:TABLE\s+)?(?:public\.)?"?([a-zA-Z0-9_]+)"?\s+TO\s+[^;]*\banon\b/gi)) {
      revokedFromAnon.delete(match[1].toLowerCase());
    }
  }

  const allRelations = new Set([...tables, ...views]);
  const files = walkFiles(FRONTEND_SRC);

  for (const file of files) {
    const content = fs.readFileSync(file, 'utf8');
    const rel = relPath(file);
    const isPublicOrSharedService =
      rel.includes('/(public)/') || rel.includes('/services/listings.ts') || rel.includes('/services/reviews.ts');

    // 1. Check .from('table') exists in migrations (skip supabase.storage.from('bucket'))
    for (const match of content.matchAll(/\.from\(\s*['"`]([a-zA-Z0-9_]+)['"`]\s*\)/g)) {
      const prefix = content.slice(Math.max(0, match.index - 15), match.index);
      if (prefix.includes('.storage')) continue;
      const table = match[1].toLowerCase();
      const line = lineNumberAt(content, match.index);
      if (!allRelations.has(table)) {
        findings.push(
          finding('P0', 'SCHEMA_UNKNOWN_TABLE', rel, line, `Table/view "${table}" does not exist in supabase/migrations/*.sql`, match[0])
        );
      }
      // 2. Check anon-revoked views queried from public/SSR services
      if (isPublicOrSharedService && revokedFromAnon.has(table)) {
        findings.push(
          finding('P0', 'ANON_REVOKED_RELATION', rel, line, `"${table}" is REVOKED from anon but queried in public/SSR code (will hit 42501)`, match[0])
        );
      }
      // 3. Check .upsert(..., { onConflict: '...' }) has a backing UNIQUE constraint
      const windowAfter = content.slice(match.index, match.index + 500);
      const conflictMatch = windowAfter.match(/\.upsert\([\s\S]*?onConflict\s*:\s*['"`]([^'"`]+)['"`]/);
      if (conflictMatch && tables.has(table)) {
        const conflictCols = conflictMatch[1].replace(/\s+/g, '').toLowerCase();
        const uqSet = uniqueColsByTable.get(table) || new Set();
        if (!uqSet.has(conflictCols)) {
          findings.push(
            finding(
              'P1',
              'UPSERT_MISSING_UNIQUE',
              rel,
              lineNumberAt(content, match.index + conflictMatch.index),
              `upsert on "${table}" uses onConflict: "${conflictCols}", but no matching UNIQUE/PK constraint was detected in migrations (risk of Postgres 42P10)`,
              conflictMatch[0]
            )
          );
        }
      }
    }
  }

  return findings;
}
