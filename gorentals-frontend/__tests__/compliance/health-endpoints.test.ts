// gorentals-frontend/__tests__/compliance/health-endpoints.test.ts
import { describe, it, expect, vi, beforeEach } from 'vitest';
import { GET as getKycHealth } from '@/app/api/health/kyc/route';
import { GET as getGeneralHealth } from '@/app/api/health/route';

// Mock supabase-admin
const mockFrom = vi.fn();
vi.mock('@/lib/supabase-admin', () => ({
  getSupabaseAdminClient: () => ({
    from: mockFrom,
  }),
}));

describe('Health & KYC Readiness Endpoints', () => {
  beforeEach(() => {
    vi.clearAllMocks();
  });

  describe('GET /api/health/kyc', () => {
    it('returns healthy 200 when all 6 wizard tables exist', async () => {
      mockFrom.mockReturnValue({
        select: vi.fn().mockResolvedValue({ error: null }),
      });

      const response = await getKycHealth();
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

    it('returns degraded 503 with missingTables list when tables are not yet migrated', async () => {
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

      const response = await getKycHealth();
      const json = await response.json();

      expect(response.status).toBe(503);
      expect(json.status).toBe('degraded');
      expect(json.allTablesReady).toBe(false);
      expect(json.missingTables).toContain('kyc_drafts');
      expect(json.missingTables).toContain('owner_tax_profiles');
    });

    it('returns degraded 503 when a database connectivity error occurs on table check', async () => {
      mockFrom.mockReturnValue({
        select: vi.fn().mockResolvedValue({
          error: { code: 'PGRST000', message: 'connection refused' },
        }),
      });

      const response = await getKycHealth();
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

      const response = await getGeneralHealth();
      const json = await response.json();

      expect(response.status).toBe(200);
      expect(json.status).toBe('healthy');
      expect(json.services.database).toBe('healthy');
    });
  });
});
