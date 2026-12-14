import fs from 'node:fs';
import path from 'node:path';
import { FRONTEND_SRC, REPO_ROOT, walkFiles, relPath, lineNumberAt, finding } from './_utils.mjs';

function buildRouteManifest() {
  const appDir = path.join(FRONTEND_SRC, 'app');
  const pages = walkFiles(appDir, ['.tsx']).filter((f) => f.endsWith('page.tsx'));
  const patterns = new Set(['/']);

  for (const p of pages) {
    const rel = path.relative(appDir, path.dirname(p)).replace(/\\/g, '/');
    const segments = rel
      .split('/')
      .filter((s) => s && s !== '.' && !/^\(.+\)$/.test(s) && !s.startsWith('@'));
    patterns.add(segments.length === 0 ? '/' : `/${segments.join('/')}`);
  }

  const nextConfigPath = path.join(REPO_ROOT, 'gorentals-frontend', 'next.config.ts');
  if (fs.existsSync(nextConfigPath)) {
    const nc = fs.readFileSync(nextConfigPath, 'utf8');
    for (const src of nc.matchAll(/source\s*:\s*['"`]([^'"`]+)['"`]/g)) {
      patterns.add(src[1]);
    }
  }

  return Array.from(patterns).map((pattern) => {
    const regexStr = pattern
      .split('/')
      .map((seg) => {
        if (!seg) return '';
        if (seg.startsWith('[[...') || seg.startsWith('[...')) return '.*';
        if ((seg.startsWith('[') && seg.endsWith(']')) || seg.startsWith(':')) return '[^/]+';
        return seg.replace(/[.*+?^${}()|[\]\\]/g, '\\$&');
      })
      .join('/');
    return new RegExp(`^${regexStr || '/'}/?$`);
  });
}

function isStaticRouteValid(rawHref, routeRegexes) {
  if (!rawHref.startsWith('/') || rawHref.startsWith('//') || rawHref.startsWith('/api/')) return true;
  const pathname = rawHref.split('?')[0].split('#')[0];
  if (!pathname || pathname === '/') return true;
  if (/\.(?:png|jpg|jpeg|svg|webp|ico|pdf|xml|txt)$/i.test(pathname)) return true;
  return routeRegexes.some((rx) => rx.test(pathname));
}

export default async function scanRoutesLinksAndDeadUi() {
  const findings = [];
  const routeRegexes = buildRouteManifest();

  for (const file of walkFiles(FRONTEND_SRC, ['.tsx', '.ts'])) {
    const content = fs.readFileSync(file, 'utf8');
    const rel = relPath(file);

    for (const m of content.matchAll(/(?:<Link[^>]*\bhref|router\.push)\s*(?:=|\()\s*["'](\/[^"'${}\s]*)["']/g)) {
      const href = m[1];
      if (!isStaticRouteValid(href, routeRegexes)) {
        findings.push(
          finding('P1', 'BROKEN_INTERNAL_ROUTE', rel, lineNumberAt(content, m.index), `Static route "${href}" does not match any app/**/page.tsx or redirect`, m[0])
        );
      }
    }

    if (rel.endsWith('.tsx')) {
      for (const m of content.matchAll(/href\s*=\s*["'](#|\s*)["']/g)) {
        findings.push(finding('P1', 'DEAD_HREF', rel, lineNumberAt(content, m.index), 'Dead placeholder href="#" or empty href', m[0]));
      }
      for (const m of content.matchAll(/onClick\s*=\s*\{\s*\(\s*\)\s*=>\s*\{\s*\}\s*\}/g)) {
        findings.push(finding('P1', 'DEAD_ONCLICK', rel, lineNumberAt(content, m.index), 'Empty no-op onClick={() => {}} handler', m[0]));
      }
      for (const m of content.matchAll(/<Link[^>]*href\s*=\s*(?:["']mailto:|{\s*[^}]*mailto:)/g)) {
        findings.push(finding('P2', 'MAILTO_IN_NEXT_LINK', rel, lineNumberAt(content, m.index), 'Use <a href="mailto:..."> instead of Next.js <Link> for mailto links', m[0]));
      }
      if (/^\s*['"]use client['"]/.test(content)) {
        for (const m of content.matchAll(/export\s+const\s+(preferredRegion|maxDuration|dynamic|revalidate)\s*=/g)) {
          findings.push(finding('P2', 'CLIENT_SEGMENT_CONFIG', rel, lineNumberAt(content, m.index), `Route segment config "${m[1]}" is ignored inside a 'use client' file`, m[0]));
        }
      }
    }
  }
  return findings;
}
