import fs from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';

const __filename = fileURLToPath(import.meta.url);
const __dirname = path.dirname(__filename);

export const REPO_ROOT = path.resolve(__dirname, '../../..');
export const FRONTEND_SRC = path.join(REPO_ROOT, 'gorentals-frontend', 'src');
export const MIGRATIONS_DIR = path.join(REPO_ROOT, 'supabase', 'migrations');

export function walkFiles(dir, extensions = ['.ts', '.tsx'], ignoreDirs = ['node_modules', '.next', '__tests__']) {
  const results = [];
  if (!fs.existsSync(dir)) return results;
  for (const entry of fs.readdirSync(dir, { withFileTypes: true })) {
    if (ignoreDirs.includes(entry.name)) continue;
    const full = path.join(dir, entry.name);
    if (entry.isDirectory()) {
      results.push(...walkFiles(full, extensions, ignoreDirs));
    } else if (extensions.some((ext) => entry.name.endsWith(ext)) && !entry.name.endsWith('.test.ts') && !entry.name.endsWith('.test.tsx')) {
      results.push(full);
    }
  }
  return results;
}

export function relPath(absPath) {
  return path.relative(REPO_ROOT, absPath).replace(/\\/g, '/');
}

export function lineNumberAt(content, index) {
  return content.slice(0, index).split('\n').length;
}

export function readMigrations() {
  if (!fs.existsSync(MIGRATIONS_DIR)) return [];
  return fs
    .readdirSync(MIGRATIONS_DIR)
    .filter((f) => f.endsWith('.sql'))
    .sort()
    .map((file) => {
      const fullPath = path.join(MIGRATIONS_DIR, file);
      return { file, rel: relPath(fullPath), content: fs.readFileSync(fullPath, 'utf8') };
    });
}

export function finding(severity, rule, file, line, message, snippet = '') {
  return { severity, rule, file, line, message, snippet: snippet.trim().slice(0, 140) };
}
