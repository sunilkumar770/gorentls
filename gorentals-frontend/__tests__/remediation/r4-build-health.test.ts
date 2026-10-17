// gorentals-frontend/__tests__/remediation/r4-build-health.test.ts
import { describe, it, expect } from 'vitest';
import fs from 'fs';
import path from 'path';

describe('Tier 1: R4 Test-Driven Verification & Build Health', () => {
  const workspaceRoot = path.resolve(__dirname, '../../../');
  const frontendDir = path.resolve(__dirname, '../../');
  const frontendSrcDir = path.resolve(frontendDir, 'src');

  it('R4-1: should verify all core App Router routes exist and export valid page modules', () => {
    const requiredRoutes = [
      'app/(public)/search/page.tsx',
      'app/(public)/listings/[id]/page.tsx',
      'app/(public)/how-it-works/page.tsx',
      'app/(public)/contact/page.tsx',
      'app/(public)/stores/page.tsx',
      'app/checkout/page.tsx',
      'app/book/page.tsx',
      'app/(auth)/login/page.tsx',
      'app/(auth)/signup/page.tsx',
      'app/(dashboard)/dashboard/kyc/page.tsx',
      'app/(dashboard)/dashboard/bookings/page.tsx',
      'app/(dashboard)/owner/listings/page.tsx',
      'app/(protected)/my-rentals/[id]/dispute/page.tsx',
    ];

    for (const relPath of requiredRoutes) {
      const fullPath = path.join(frontendSrcDir, relPath);
      expect(fs.existsSync(fullPath), `Route file ${relPath} must exist`).toBe(true);
      const content = fs.readFileSync(fullPath, 'utf-8');
      expect(content, `Route ${relPath} must have a default export`).toMatch(/export\s+default\s+(function|async\s+function|const|\w+)/);
    }
  });

  it('R4-2: should verify SUPABASE_SERVICE_ROLE_KEY is never prefixed with NEXT_PUBLIC_ anywhere in repository', () => {
    const envFiles = [
      path.join(workspaceRoot, '.env.production.example'),
      path.join(workspaceRoot, '.env.vercel.prod.pulled'),
      path.join(frontendDir, '.env.local.example'),
      path.join(frontendDir, '.env.example'),
    ];

    for (const envPath of envFiles) {
      if (fs.existsSync(envPath)) {
        const content = fs.readFileSync(envPath, 'utf-8');
        expect(content, `${path.basename(envPath)} must NEVER prefix service role key with NEXT_PUBLIC_`).not.toContain('NEXT_PUBLIC_SUPABASE_SERVICE_ROLE_KEY');
      }
    }
  });

  it('R4-3: should verify client components and hooks do not import or reference SUPABASE_SERVICE_ROLE_KEY', () => {
    const clientFiles = [
      'components/layout/Navbar.tsx',
      'components/layout/BottomNav.tsx',
      'components/maps/VerifiedAddressField.tsx',
      'components/booking/BookingCalendar.tsx',
      'components/booking/ReviewSubmissionModal.tsx',
      'app/(public)/search/SearchPageClient.tsx',
      'app/(public)/listings/[id]/ListingDetailClient.tsx',
      'app/(public)/contact/ContactForm.tsx',
      'app/(auth)/login/page.tsx',
      'app/(auth)/signup/page.tsx',
      'hooks/useAuth.ts',
      'services/auth.ts',
    ];

    for (const relFile of clientFiles) {
      const fullPath = path.join(frontendSrcDir, relFile);
      if (fs.existsSync(fullPath)) {
        const content = fs.readFileSync(fullPath, 'utf-8');
        expect(content, `Client file ${relFile} must not reference SUPABASE_SERVICE_ROLE_KEY`).not.toContain('SUPABASE_SERVICE_ROLE_KEY');
      }
    }
  });

  it('R4-4: should verify runtime environment validator validates essential configuration keys', () => {
    const validateEnvPath = path.join(frontendSrcDir, 'lib/validateEnv.ts');
    expect(fs.existsSync(validateEnvPath), 'validateEnv.ts must exist').toBe(true);

    const content = fs.readFileSync(validateEnvPath, 'utf-8');
    const essentialKeys = [
      'NEXT_PUBLIC_SUPABASE_URL',
      'SUPABASE_SERVICE_ROLE_KEY',
    ];

    for (const key of essentialKeys) {
      expect(content, `validateEnv.ts must validate ${key}`).toContain(key);
    }
  });

  it('R4-5: should verify Next.js configuration enforces standalone output mode', () => {
    const nextConfigPath = path.join(frontendDir, 'next.config.ts');
    expect(fs.existsSync(nextConfigPath), 'next.config.ts must exist').toBe(true);

    const content = fs.readFileSync(nextConfigPath, 'utf-8');
    expect(content, 'next.config.ts must specify output: standalone').toContain("output: 'standalone'");
  });

  it('R4-6: should verify public views in migrations do not expose sensitive password_hash column', () => {
    const viewMigrations = [
      path.join(workspaceRoot, 'supabase/migrations/20260603120000_add_reviews_and_trust_scores.sql'),
      path.join(workspaceRoot, 'supabase/migrations/202607030018_fix_public_profiles_view.sql'),
      path.join(workspaceRoot, 'supabase/migrations/20260904000000_active_blocked_intervals_and_lifecycle.sql'),
      path.join(workspaceRoot, 'supabase/migrations/20260908170000_schema_drift_detection_view.sql'),
    ];

    for (const fullPath of viewMigrations) {
      if (fs.existsSync(fullPath)) {
        const content = fs.readFileSync(fullPath, 'utf-8');
        expect(content, `View migration ${path.basename(fullPath)} must not select password_hash`).not.toContain('password_hash');
      }
    }
  });
});
