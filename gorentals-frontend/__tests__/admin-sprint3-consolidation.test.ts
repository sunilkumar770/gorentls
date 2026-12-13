import { describe, it, expect, vi, beforeEach, afterEach } from 'vitest';
import fs from 'fs';
import path from 'path';

describe('Sprint 3: Admin Console Consolidation & Realtime Hygiene', () => {
  const adminRoot = path.resolve(__dirname, '../src/app/(protected)/admin');
  const legacyCompliancePath = path.resolve(__dirname, '../src/app/(dashboard)/admin/compliance/page.tsx');
  const protectedCompliancePath = path.resolve(__dirname, '../src/app/(protected)/admin/compliance/page.tsx');

  function walkTsFiles(dir: string): string[] {
    const out: string[] = [];
    for (const entry of fs.readdirSync(dir, { withFileTypes: true })) {
      const full = path.join(dir, entry.name);
      if (entry.isDirectory()) out.push(...walkTsFiles(full));
      else if (entry.name.endsWith('.ts') || entry.name.endsWith('.tsx')) out.push(full);
    }
    return out;
  }

  it('(1) zero raw supabase.channel() calls remain anywhere under src/app/(protected)/admin/', () => {
    const files = walkTsFiles(adminRoot);
    const offenders: string[] = [];
    for (const file of files) {
      const content = fs.readFileSync(file, 'utf8');
      if (content.includes('.channel(')) {
        offenders.push(path.relative(adminRoot, file));
      }
    }
    expect(offenders).toEqual([]);
  });

  it('(2) compliance console lives under (protected)/admin/compliance and legacy (dashboard)/admin/compliance is removed', () => {
    expect(fs.existsSync(protectedCompliancePath)).toBe(true);
    expect(fs.existsSync(legacyCompliancePath)).toBe(false);
  });

  it('(3) kyc-review redirects unauthenticated users to /admin/login instead of /login', () => {
    const kycReviewSrc = fs.readFileSync(path.join(adminRoot, 'kyc-review/page.tsx'), 'utf8');
    expect(kycReviewSrc).not.toContain("'/login?from=/admin/kyc-review'");
    expect(kycReviewSrc).toContain('/admin/login');
  });

  it('(4) AdminConfirmModal exists and enforces required reason validation', () => {
    const modalPath = path.join(adminRoot, 'components/AdminConfirmModal.tsx');
    expect(fs.existsSync(modalPath)).toBe(true);
    const src = fs.readFileSync(modalPath, 'utf8');
    expect(src).toContain('role="dialog"');
    expect(src).toContain('requireReason');
    expect(src).toContain('isReasonInvalid');
  });
});
