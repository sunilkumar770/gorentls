import fs from 'node:fs';
import { FRONTEND_SRC, walkFiles, relPath, lineNumberAt, readMigrations, finding } from './_utils.mjs';

function extractStatementChain(content, startIndex) {
  let depth = 0;
  let inQuote = null;
  const maxEnd = Math.min(content.length, startIndex + 2500);
  for (let i = startIndex; i < maxEnd; i++) {
    const ch = content[i];
    if (inQuote) {
      if (ch === inQuote && content[i - 1] !== '\\') inQuote = null;
      continue;
    }
    if (ch === "'" || ch === '"' || ch === '`') {
      inQuote = ch;
      continue;
    }
    if (ch === '(' || ch === '{' || ch === '[') depth += 1;
    else if ((ch === ')' || ch === '}' || ch === ']') && depth > 0) depth -= 1;
    else if (ch === ';' && depth === 0) {
      return content.slice(startIndex, i + 1);
    }
  }
  return content.slice(startIndex, maxEnd);
}

export default async function scanSchemaAndOnConflict() {
  const findings = [];
  const migrations = readMigrations();

  const tables = new Set();
  const views = new Set();
  const uniqueColsByTable = new Map(); // table -> Map<indexOrConstraintName, colExpr>
  const revokedFromAnon = new Set();

  const addUnique = (table, keyName, colsRaw) => {
    const t = table.toLowerCase();
    if (!uniqueColsByTable.has(t)) uniqueColsByTable.set(t, new Map());
    const norm = colsRaw.replace(/["`\s]/g, '').toLowerCase();
    uniqueColsByTable.get(t).set(keyName.toLowerCase(), norm);
  };

  for (const m of migrations) {
    const sql = m.content;
    for (const match of sql.matchAll(/DROP\s+TABLE\s+(?:IF\s+EXISTS\s+)?(?:public\.)?"?([a-zA-Z0-9_]+)"?/gi)) {
      const t = match[1].toLowerCase();
      tables.delete(t);
      uniqueColsByTable.delete(t);
    }
    for (const match of sql.matchAll(/DROP\s+(?:MATERIALIZED\s+)?VIEW\s+(?:IF\s+EXISTS\s+)?(?:public\.)?"?([a-zA-Z0-9_]+)"?/gi)) {
      views.delete(match[1].toLowerCase());
    }
    for (const match of sql.matchAll(/DROP\s+INDEX\s+(?:IF\s+EXISTS\s+)?(?:public\.)?"?([a-zA-Z0-9_]+)"?/gi)) {
      const idxName = match[1].toLowerCase();
      for (const map of uniqueColsByTable.values()) map.delete(idxName);
    }

    for (const match of sql.matchAll(/CREATE\s+TABLE\s+(?:IF\s+NOT\s+EXISTS\s+)?(?:public\.)?"?([a-zA-Z0-9_]+)"?\s*\(([\s\S]*?)\);/gi)) {
      const t = match[1].toLowerCase();
      tables.add(t);
      const body = match[2];
      for (const pk of body.matchAll(/([a-zA-Z0-9_]+)\s+[^,\n]*\b(?:PRIMARY\s+KEY|UNIQUE)\b/gi)) {
        addUnique(t, `col:${pk[1]}`, pk[1]);
      }
      for (const uq of body.matchAll(/(?:CONSTRAINT\s+([a-zA-Z0-9_]+)\s+)?(?:PRIMARY\s+KEY|UNIQUE)\s*\(([^)]+)\)/gi)) {
        addUnique(t, uq[1] || `cols:${uq[2]}`, uq[2]);
      }
    }
    for (const match of sql.matchAll(/CREATE\s+(?:OR\s+REPLACE\s+)?(?:MATERIALIZED\s+)?VIEW\s+(?:public\.)?"?([a-zA-Z0-9_]+)"?/gi)) {
      views.add(match[1].toLowerCase());
    }
    for (const match of sql.matchAll(/ALTER\s+TABLE\s+(?:IF\s+EXISTS\s+)?(?:ONLY\s+)?(?:public\.)?"?([a-zA-Z0-9_]+)"?[\s\S]*?ADD\s+(?:CONSTRAINT\s+(\S+)\s+)?UNIQUE\s*\(([^)]+)\)/gi)) {
      addUnique(match[1], match[2] || `cols:${match[3]}`, match[3]);
    }
    // Exclude partial unique indexes (WHERE ...) because PostgREST ON CONFLICT (cols) cannot infer partial indexes
    for (const match of sql.matchAll(/CREATE\s+UNIQUE\s+INDEX\s+(?:IF\s+NOT\s+EXISTS\s+)?(?:public\.)?"?([a-zA-Z0-9_]+)"?\s+ON\s+(?:public\.)?"?([a-zA-Z0-9_]+)"?\s*(?:USING\s+\w+\s*)?\(([^)]+)\)([\s\S]*?);/gi)) {
      if (/\bWHERE\b/i.test(match[4])) continue;
      addUnique(match[2], match[1], match[3]);
    }
    for (const match of sql.matchAll(/REVOKE\s+(?:ALL|SELECT)[\s\S]*?ON\s+(?:TABLE\s+)?(?:public\.)?"?([a-zA-Z0-9_]+)"?\s+FROM\s+([^;]+);/gi)) {
      if (/\b(?:anon|PUBLIC)\b/i.test(match[2])) revokedFromAnon.add(match[1].toLowerCase());
    }
    for (const match of sql.matchAll(/GRANT\s+(?:ALL|SELECT)[\s\S]*?ON\s+(?:TABLE\s+)?(?:public\.)?"?([a-zA-Z0-9_]+)"?\s+TO\s+([^;]+);/gi)) {
      if (/\b(?:anon|PUBLIC)\b/i.test(match[2])) revokedFromAnon.delete(match[1].toLowerCase());
    }
  }

  const allRelations = new Set([...tables, ...views]);
  const files = walkFiles(FRONTEND_SRC);

  for (const file of files) {
    const content = fs.readFileSync(file, 'utf8');
    const rel = relPath(file);
    const isPublicOrSharedService =
      rel.includes('/(public)/') || rel.includes('/services/listings.ts') || rel.includes('/services/reviews.ts');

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
      if (isPublicOrSharedService && revokedFromAnon.has(table)) {
        findings.push(
          finding('P0', 'ANON_REVOKED_RELATION', rel, line, `"${table}" is REVOKED from anon but queried in public/SSR code (will hit 42501)`, match[0])
        );
      }

      const stmtChain = extractStatementChain(content, match.index);
      const conflictMatch = stmtChain.match(/\.upsert\([\s\S]*?onConflict\s*:\s*['"`]([^'"`]+)['"`]/);
      if (conflictMatch && tables.has(table)) {
        const conflictCols = conflictMatch[1].replace(/\s+/g, '').toLowerCase();
        const uqCols = new Set((uniqueColsByTable.get(table) || new Map()).values());
        if (!uqCols.has(conflictCols)) {
          findings.push(
            finding(
              'P1',
              'UPSERT_MISSING_UNIQUE',
              rel,
              lineNumberAt(content, match.index + conflictMatch.index),
              `upsert on "${table}" uses onConflict: "${conflictCols}", but no matching non-partial UNIQUE/PK constraint was detected in migrations (risk of Postgres 42P10)`,
              conflictMatch[0]
            )
          );
        }
      }
    }
  }

  return findings;
}
