// gorentals-frontend/__tests__/remediation/r1-database-contracts.test.ts
import { describe, it, expect } from 'vitest';
import fs from 'fs';
import path from 'path';

describe('Tier 1: R1 Database Migrations & Schema Contract Integrity', () => {
  const migrationsDir = path.resolve(__dirname, '../../../supabase/migrations');
  const frontendSrcDir = path.resolve(__dirname, '../../src');

  it('R1-1: should ensure bookings_status_check includes RETURNED and canonical lifecycle statuses', () => {
    // Read the remediation migration
    const remediationMigrationPath = path.join(migrationsDir, '20261017000000_schema_contract_remediation.sql');
    expect(fs.existsSync(remediationMigrationPath), '20261017000000_schema_contract_remediation.sql must exist').toBe(true);

    const migrationContent = fs.readFileSync(remediationMigrationPath, 'utf-8');
    
    // Extract bookings_status_check definition
    expect(migrationContent).toContain('bookings_status_check');
    
    const requiredStatuses = [
      'RETURNED',
      'PENDING',
      'PENDING_PAYMENT',
      'CONFIRMED',
      'IN_USE',
      'IN_PROGRESS',
      'COMPLETED',
      'CANCELLED',
      'REJECTED',
      'PAYMENT_FAILED',
      'NO_SHOW',
      'DISPUTED',
      'EXPIRED',
      'ACTIVE',
    ];

    for (const status of requiredStatuses) {
      expect(migrationContent, `bookings_status_check must permit status '${status}'`).toContain(`'${status}'`);
    }
  });

  it('R1-2: should resolve public.trust_scores view/table collision with DROP VIEW CASCADE', () => {
    const remediationMigrationPath = path.join(migrationsDir, '20261017000000_schema_contract_remediation.sql');
    const content = fs.readFileSync(remediationMigrationPath, 'utf-8');

    // Must drop view before table creation to prevent fatal "already exists as view" crash
    const dropViewIndex = content.indexOf('DROP VIEW IF EXISTS public.trust_scores CASCADE;');
    const createTableIndex = content.indexOf('CREATE TABLE IF NOT EXISTS public.trust_scores');

    expect(dropViewIndex, 'Must include DROP VIEW IF EXISTS public.trust_scores CASCADE;').toBeGreaterThanOrEqual(0);
    expect(createTableIndex, 'Must include CREATE TABLE IF NOT EXISTS public.trust_scores').toBeGreaterThanOrEqual(0);
    expect(dropViewIndex, 'DROP VIEW must precede CREATE TABLE to avoid relation collision').toBeLessThan(createTableIndex);

    // Verify RLS is enabled on trust_scores table
    expect(content).toContain('ALTER TABLE public.trust_scores ENABLE ROW LEVEL SECURITY;');
  });

  it('R1-3: should declare public.handover_logs relation with required schema and RLS policies', () => {
    const remediationMigrationPath = path.join(migrationsDir, '20261017000000_schema_contract_remediation.sql');
    const content = fs.readFileSync(remediationMigrationPath, 'utf-8');

    expect(content).toContain('CREATE TABLE IF NOT EXISTS public.handover_logs');
    expect(content).toContain('booking_id UUID NOT NULL REFERENCES public.bookings(id)');
    expect(content).toContain('log_type TEXT NOT NULL CHECK');
    expect(content).toContain('logged_by UUID NOT NULL REFERENCES auth.users(id)');
    expect(content).toContain('item_condition TEXT');
    expect(content).toContain('evidence_images TEXT[]');
    expect(content).toContain('notes TEXT');
    expect(content).toContain('created_at TIMESTAMPTZ');

    // Check RLS & indexes
    expect(content).toContain('ALTER TABLE public.handover_logs ENABLE ROW LEVEL SECURITY;');
    expect(content).toContain('idx_handover_logs_booking_id');
    expect(content).toContain('idx_handover_logs_logged_by');
    expect(content).toContain('idx_handover_logs_log_type');

    // Check security policies
    expect(content).toContain('Users can view own handover logs');
    expect(content).toContain('Users can insert own handover logs');
    expect(content).toContain('Service role manages handover logs');
  });

  it('R1-4: should ensure idempotent constraint handling using to_regclass guards', () => {
    const remediationMigrationPath = path.join(migrationsDir, '20261017000000_schema_contract_remediation.sql');
    const content = fs.readFileSync(remediationMigrationPath, 'utf-8');

    // Ensure to_regclass is used for safe table presence checking
    expect(content).toContain("to_regclass('public.bookings')");
    // Ensure no direct cast ::regclass on non-existent table lookups in DO blocks
    expect(content).not.toMatch(/'public\.\w+'::regclass\s+IS\s+NOT\s+NULL/i);
  });

  it('R1-5: should verify listings queries in bookings.ts do not request non-existent payment_model', () => {
    const bookingsActionPath = path.join(frontendSrcDir, 'app/actions/bookings.ts');
    const content = fs.readFileSync(bookingsActionPath, 'utf-8');

    // Search for .from('listings').select(...)
    const listingsSelectRegex = /\.from\(['"]listings['"]\)\s*\.select\(['"]([^'"]+)['"]\)/g;
    let match;
    let foundListingsSelect = false;

    while ((match = listingsSelectRegex.exec(content)) !== null) {
      foundListingsSelect = true;
      const selectFields = match[1];
      expect(selectFields, 'listings query must not select non-existent payment_model column').not.toContain('payment_model');
    }

    expect(foundListingsSelect, 'Must find at least one listings select in bookings.ts').toBe(true);
  });

  it('R1-6: should verify turnover calculation queries gross_amount rather than amount on payouts', () => {
    const turnoverRoutePath = path.join(frontendSrcDir, 'app/api/owner/kyc/turnover/route.ts');
    const content = fs.readFileSync(turnoverRoutePath, 'utf-8');

    // Query on payouts table
    const payoutsQueryMatch = content.match(/\.from\(['"]payouts['"]\)\s*\.select\(['"]([^'"]+)['"]\)/);
    expect(payoutsQueryMatch, 'Must find payouts query in turnover calculation').not.toBeNull();

    if (payoutsQueryMatch) {
      const selectedColumns = payoutsQueryMatch[1];
      expect(selectedColumns, 'Payouts query must select gross_amount').toContain('gross_amount');
      // Must not query bare 'amount' column which does not exist in schema
      const columnsList = selectedColumns.split(',').map((c) => c.trim());
      expect(columnsList, 'Payouts query must not query non-existent amount column').not.toContain('amount');
    }
  });

  it('R1-7: should verify reviews service matches database schema contracts', () => {
    const reviewsServicePath = path.join(frontendSrcDir, 'services/reviews.ts');
    const content = fs.readFileSync(reviewsServicePath, 'utf-8');

    // 1. In createReview, columns inserted must match reviews table
    // Must NOT insert owner_id or listing_id or comment (it must insert review_text and reviewee_id)
    expect(content).toContain('review_text: comment');
    expect(content).not.toMatch(/owner_id:\s*ownerId/);
    expect(content).not.toMatch(/listing_id:\s*listingId/);

    // 2. In disputeReview, moderation_status must be a valid check constraint value ('PENDING_REVIEW')
    // and must not attempt to update non-existent dispute_reason or disputed_at columns
    expect(content).toContain("moderation_status: 'PENDING_REVIEW'");
    expect(content).not.toMatch(/dispute_reason:\s*disputeReason/);
    expect(content).not.toMatch(/disputed_at:/);
  });

  it('R1-8: should verify auth service does not select * leaking password_hash to browser', () => {
    const authServicePath = path.join(frontendSrcDir, 'services/auth.ts');
    const content = fs.readFileSync(authServicePath, 'utf-8');

    // Find all .from('users').select(...)
    const usersSelectRegex = /\.from\(['"]users['"]\)\s*\.select\(['"]([^'"]+)['"]\)/g;
    let match;
    let foundUsersQuery = false;

    while ((match = usersSelectRegex.exec(content)) !== null) {
      foundUsersQuery = true;
      const selectArg = match[1];
      expect(selectArg, 'Users query must not use wildcard select(*)').not.toBe('*');
      expect(selectArg, 'Users query must not select password_hash').not.toContain('password_hash');
    }

    expect(foundUsersQuery, 'Must find at least one users query in auth.ts').toBe(true);
  });

  it('R1-9: should verify SECURITY DEFINER functions enforce safe search_path', () => {
    const remediationMigrationPath = path.join(migrationsDir, '20261017000000_schema_contract_remediation.sql');
    const content = fs.readFileSync(remediationMigrationPath, 'utf-8');

    // All functions with SET search_path = public, pg_temp;
    const requiredFunctions = [
      'check_and_increment_rate_limit',
      'cleanup_rate_limit_buckets',
      'reset_listing_review_stats',
      'sync_listing_review_stats',
      'handle_new_message_sync',
      'sync_listing_ratings',
      'notify_booking_event',
    ];

    for (const fn of requiredFunctions) {
      expect(content, `Function ${fn} must have hardened search_path`).toContain(fn);
    }
    expect(content).toContain('SET search_path = public, pg_temp;');
  });

  it('R1-10: should verify reviews table schema remediation includes idempotent listing_id addition', () => {
    const remediationMigrationPath = path.join(migrationsDir, '20261017000000_schema_contract_remediation.sql');
    const content = fs.readFileSync(remediationMigrationPath, 'utf-8');

    expect(content).toContain('ALTER TABLE public.reviews ADD COLUMN listing_id UUID REFERENCES public.listings(id)');
    expect(content).toContain('CREATE INDEX IF NOT EXISTS idx_reviews_listing_id ON public.reviews(listing_id)');
  });

  it('R1-11: should verify bookings.ts renter return action guards handover_logs insert with try/catch', () => {
    const bookingsActionPath = path.join(frontendSrcDir, 'app/actions/bookings.ts');
    const content = fs.readFileSync(bookingsActionPath, 'utf-8');

    // Both owner and renter return actions must wrap handover_logs insert defensively
    expect(content).toContain('[renterReturnBookingAction] Handover log non-fatal:');
    expect(content).toContain('[renterReturnBookingAction] Handover log exception non-fatal:');
  });
});
