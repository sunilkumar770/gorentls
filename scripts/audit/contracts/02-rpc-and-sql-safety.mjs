import fs from 'node:fs';
import { FRONTEND_SRC, walkFiles, relPath, lineNumberAt, readMigrations, finding } from './_utils.mjs';

function extractParenGroup(str, openParenIndex) {
  let depth = 0;
  for (let i = openParenIndex; i < str.length; i++) {
    if (str[i] === '(') depth += 1;
    else if (str[i] === ')') {
      depth -= 1;
      if (depth === 0) return { content: str.slice(openParenIndex + 1, i), endIndex: i };
    }
  }
  return null;
}

function splitTopLevelCommas(argStr) {
  const parts = [];
  let depth = 0;
  let inSingleQuote = false;
  let start = 0;
  for (let i = 0; i < argStr.length; i++) {
    const ch = argStr[i];
    if (ch === "'" && argStr[i - 1] !== '\\') inSingleQuote = !inSingleQuote;
    if (inSingleQuote) continue;
    if (ch === '(') depth += 1;
    else if (ch === ')' && depth > 0) depth -= 1;
    else if (ch === ',' && depth === 0) {
      parts.push(argStr.slice(start, i).trim());
      start = i + 1;
    }
  }
  const tail = argStr.slice(start).trim();
  if (tail) parts.push(tail);
  return parts;
}

export default async function scanRpcAndSqlSafety() {
  const findings = [];
  const migrations = readMigrations();
  const latestFnDef = new Map(); // fnName -> { rel, line, args, body, isSecDef, hasSearchPath, grantedAnon }
  const triggerInsertEvents = new Set(); // fnNames triggered on INSERT

  for (const m of migrations) {
    const sql = m.content;
    const fnHeaderRegex = /CREATE\s+(?:OR\s+REPLACE\s+)?FUNCTION\s+(?:public\.)?([a-zA-Z0-9_]+)\s*\(/gi;
    for (const match of sql.matchAll(fnHeaderRegex)) {
      const fnName = match[1].toLowerCase();
      const openIdx = match.index + match[0].length - 1;
      const paren = extractParenGroup(sql, openIdx);
      if (!paren) continue;
      const afterArgs = sql.slice(paren.endIndex + 1);
      const bodyMatch = afterArgs.match(/^([\s\S]*?(?:\$\$[\s\S]*?\$\$|\$[a-zA-Z_]*\$[\s\S]*?\$[a-zA-Z_]*\$))/i);
      if (!bodyMatch) continue;
      const headerAndBody = sql.slice(match.index, paren.endIndex + 1) + bodyMatch[1];
      const line = lineNumberAt(sql, match.index);
      const args = splitTopLevelCommas(paren.content)
        .filter(Boolean)
        .map((a) => a.replace(/^(?:IN|OUT|INOUT|VARIADIC)\s+/i, '').split(/\s+/)[0].toLowerCase());

      const isSecDef = /SECURITY\s+DEFINER/i.test(headerAndBody);
      const hasSearchPath = /SET\s+search_path\s*(?:=|TO)\s*/i.test(headerAndBody);
      const prev = latestFnDef.get(fnName);
      latestFnDef.set(fnName, {
        rel: m.rel,
        line,
        args,
        body: headerAndBody,
        isSecDef,
        hasSearchPath,
        grantedAnon: prev ? prev.grantedAnon : false,
      });
    }

    // Track trigger events per executed function
    for (const tr of sql.matchAll(/CREATE\s+TRIGGER\s+\S+\s+(?:BEFORE|AFTER|INSTEAD\s+OF)\s+([\s\S]*?)\s+ON\s+[\s\S]*?EXECUTE\s+(?:FUNCTION|PROCEDURE)\s+(?:public\.)?([a-zA-Z0-9_]+)\s*\(/gi)) {
      if (/\bINSERT\b/i.test(tr[1])) {
        triggerInsertEvents.add(tr[2].toLowerCase());
      }
    }

    // Track GRANT EXECUTE ... TO ... anon
    for (const g of sql.matchAll(/GRANT\s+EXECUTE\s+ON\s+FUNCTION\s+(?:public\.)?([a-zA-Z0-9_]+)\s*\([^)]*\)\s+TO\s+([^;]+);/gi)) {
      const fn = latestFnDef.get(g[1].toLowerCase());
      if (fn && /\banon\b/i.test(g[2])) fn.grantedAnon = true;
    }
    for (const r of sql.matchAll(/REVOKE\s+(?:ALL|EXECUTE)\s+ON\s+FUNCTION\s+(?:public\.)?([a-zA-Z0-9_]+)\s*\([^)]*\)\s+FROM\s+([^;]+);/gi)) {
      const fn = latestFnDef.get(r[1].toLowerCase());
      if (fn && /\banon\b/i.test(r[2])) fn.grantedAnon = false;
    }
  }

  // Audit latest SQL function definitions
  for (const [fnName, def] of latestFnDef.entries()) {
    if (def.isSecDef && !def.hasSearchPath) {
      findings.push(finding('P0', 'SQL_SECDEF_NO_SEARCH_PATH', def.rel, def.line, `SECURITY DEFINER function "${fnName}" is missing SET search_path = public, pg_temp`));
    }
    if (def.isSecDef && def.grantedAnon && /\bFROM\s+public\.users\b[\s\S]*?\bWHERE\b[\s\S]*?up\.kyc_status\s*=\s*'APPROVED'/i.test(def.body)) {
      findings.push(finding('P0', 'SQL_ANON_RENTER_PII_LEAK', def.rel, def.line, `anon-accessible SECURITY DEFINER "${fnName}" filters on up.kyc_status = 'APPROVED' (leaks regular renters)`));
    }
    if (def.isSecDef && def.grantedAnon && /UUID\[\]/i.test(def.body) && !/\[1:\d+\]|cardinality\s*\(/i.test(def.body)) {
      findings.push(finding('P1', 'SQL_UNBOUNDED_ARRAY_RPC', def.rel, def.line, `anon-accessible RPC "${fnName}" accepts UUID[] without array length cap (DoS/enumeration risk)`));
    }
    // Check trigger functions attached to INSERT triggers referencing OLD. without TG_OP = 'INSERT' guard
    if (/RETURNS\s+TRIGGER/i.test(def.body) && triggerInsertEvents.has(fnName)) {
      for (const elsif of def.body.matchAll(/ELSIF\s+([^\n]*\bOLD\.[a-zA-Z0-9_]+[^\n]*)/gi)) {
        if (!/TG_OP\s*=\s*'INSERT'|TG_OP\s*=\s*'UPDATE'/i.test(elsif[1])) {
          findings.push(finding('P1', 'SQL_TRIGGER_OLD_ON_INSERT', def.rel, def.line, `Trigger "${fnName}" runs on INSERT and accesses OLD.* in ELSIF without TG_OP guard (SQLSTATE 55000 risk)`, elsif[1]));
        }
      }
    }
  }

  // Audit TypeScript .rpc('fn', { params }) calls against latest SQL signatures
  for (const file of walkFiles(FRONTEND_SRC)) {
    const content = fs.readFileSync(file, 'utf8');
    const rel = relPath(file);
    for (const match of content.matchAll(/\.rpc\(\s*['"`]([a-zA-Z0-9_]+)['"`]\s*(?:,\s*\{([^}]*)\})?/g)) {
      const fnName = match[1].toLowerCase();
      const line = lineNumberAt(content, match.index);
      const def = latestFnDef.get(fnName);
      if (!def) {
        findings.push(finding('P0', 'RPC_UNKNOWN_FUNCTION', rel, line, `RPC "${fnName}" not found in supabase/migrations/*.sql`, match[0]));
        continue;
      }
      if (match[2]) {
        const passedKeys = [...match[2].matchAll(/([a-zA-Z0-9_]+)\s*:/g)].map((k) => k[1].toLowerCase());
        for (const key of passedKeys) {
          if (!def.args.includes(key)) {
            findings.push(finding('P0', 'RPC_PARAM_MISMATCH', rel, line, `RPC "${fnName}" passed unknown param "${key}" (expected: ${def.args.join(', ')})`, match[0]));
          }
        }
      }
    }
  }

  return findings;
}
