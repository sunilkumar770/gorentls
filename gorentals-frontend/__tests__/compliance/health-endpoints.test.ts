// gorentals-frontend/__tests__/compliance/health-endpoints.test.ts
import { describe, it, expect, vi, beforeEach, afterEach } from 'vitest';
import { NextRequest } from 'next/server';
import { GET as getKycHealth } from '@/app/api/health/kyc/route';
import { GET as getGeneralHealth } from '@/app/api/health/route';

const TEST_CRON_SECRET = 'test-cron-secret-12345';

// Mock supabase-admin
const mockFrom = vi.fn();
vi.mock('@/lib/supabase-admin', () => ({
  getSupabaseAdminClient: () => ({
    from: mockFrom,
  }),
}));

describe('Health & KYC Readiness Endpoints', () => {
  const origCronSecret = process.env.CRON_SECRET;

  beforeEach(() => {
    vi.clearAllMocks();
    vi.stubEnv('CRON_SECRET', TEST_CRON_SECRET);
  });

  afterEach(() => {
    if (origCronSecret === undefined) {
      delete process.env.CRON_SECRET;
    } else {
      vi.stubEnv('CRON_SECRET', origCronSecret);
    }
  });

  function makeAuthedRequest(path = '/api/health/kyc') {
    return new NextRequest(`http://localhost${path}`, {
      headers: { 'x-cron-secret': TEST_CRON_SECRET },
    });
  }

  describe('GET /api/health/kyc', () => {
    it('returns 401 without disclosing schema or errors when unauthenticated', async () => {
      const response = await getKycHealth(new Request('http://localhost/api/health/kyc'));
      const json = await response.json();

      expect(response.status).toBe(401);
      expect(json).toEqual({ error: 'Unauthorized' });
      expect(mockFrom).not.toHaveBeenCalled();
    });

    it('returns healthy 200 when all 6 wizard tables exist (authenticated)', async () => {
      mockFrom.mockReturnValue({
        select: vi.fn().mockResolvedValue({ error: null }),
      });

      const response = await getKycHealth(makeAuthedRequest('/api/health/kyc'));
      const json = await response.json();

      expect(response.status).toBe(200);
      expect(json.status).toBe('healthy');
      expect(json.allTablesReady).toBe(true);
      expect(json.missingTables).toEqual([]);
      expect(json.tables.kyc_drafts.exists).toBe(true);
      expect(json.tables.owner_tax_profiles.exists).toBe(true);
      expect(json.tables.kyc_declarations.exists).toBe(true);
      expect(json.tables.payout_methods.exists).toBe(true);
      expect(json.tables.owner_kyc_applications.exists).toBe(true);
      expect(json.tables.owner_consents.exists).toBe(true);
    });

    it('returns degraded 503 with missingTables list without raw DB errors when tables are missing', async () => {
      mockFrom.mockImplementation((table: string) => {
        if (table === 'kyc_drafts' || table === 'owner_tax_profiles') {
          return {
            select: vi.fn().mockResolvedValue({
              error: { code: 'PGRST205', message: `relation "public.${table}" does not exist` },
            }),
          };
        }
        return {
          select: vi.fn().mockResolvedValue({ error: null }),
        };
      });

      const response = await getKycHealth(makeAuthedRequest('/api/health/kyc'));
      const json = await response.json();

      expect(response.status).toBe(503);
      expect(json.status).toBe('degraded');
      expect(json.allTablesReady).toBe(false);
      expect(json.missingTables).toContain('kyc_drafts');
      expect(json.missingTables).toContain('owner_tax_profiles');
      expect(json.tables.kyc_drafts).toEqual({ exists: false });
    });

    it('returns degraded 503 when a database connectivity error occurs on table check', async () => {
      mockFrom.mockReturnValue({
        select: vi.fn().mockResolvedValue({
          error: { code: 'PGRST000', message: 'connection refused' },
        }),
      });

      const response = await getKycHealth(makeAuthedRequest('/api/health/kyc'));
      const json = await response.json();

      expect(response.status).toBe(503);
      expect(json.status).toBe('degraded');
      expect(json.allTablesReady).toBe(false);
      expect(json.missingTables.length).toBe(6);
    });
  });

  describe('GET /api/health', () => {
    it('returns 200 and healthy status when database is reachable', async () => {
      mockFrom.mockReturnValue({
        select: vi.fn().mockResolvedValue({ error: null }),
      });

      const response = await getGeneralHealth(makeAuthedRequest('/api/health'));
      const json = await response.json();

      expect(response.status).toBe(200);
      expect(json.status).toBe('healthy');
      expect(json.services.database).toBe('healthy');
    });
  });
});
