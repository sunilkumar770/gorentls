import { describe, it, expect, vi, beforeEach } from 'vitest';
import { createListing } from '@/services/listings';

let insertedPayload: Record<string, any> | null = null;

vi.mock('@/lib/supabase', () => ({
  supabase: {
    auth: {
      getUser: vi.fn(async () => ({
        data: { user: { id: 'test-owner-uuid-123' } },
        error: null,
      })),
    },
    from: vi.fn((table: string) => ({
      insert: vi.fn((payload: any) => {
        insertedPayload = payload;
        return {
          select: vi.fn(() => ({
            single: vi.fn(async () => ({
              data: {
                id: 'listing-created-uuid',
                ...payload,
                users_public: {
                  id: 'test-owner-uuid-123',
                  full_name: 'Test Owner',
                  user_type: 'OWNER',
                  kyc_status: 'APPROVED',
                  profile_picture: null,
                },
              },
              error: null,
            })),
          })),
        };
      }),
    })),
  },
}));

describe('Listing Payload Normalization & Schema Isolation', () => {
  beforeEach(() => {
    insertedPayload = null;
    vi.clearAllMocks();
  });

  it('should include car-specific driving fields when listing a car', async () => {
    await createListing({
      title: 'Honda City 2024 Automatic',
      description: 'Clean sedan',
      category: 'cars',
      subcategory: 'Sedan',
      price_per_day: 2000,
      security_deposit: 0,
      offers_self_drive: true,
      offers_with_driver: true,
      self_drive_price_per_day: 2000,
      with_driver_price_per_day: 2987,
      driver_notes: 'Fuel extra',
      location: 'Madhapur',
      city: 'Hyderabad',
      state: 'Telangana',
      is_available: true,
      is_published: true,
    } as any);

    expect(insertedPayload).not.toBeNull();
    expect(insertedPayload!.category).toBe('cars');
    expect(insertedPayload!.offers_self_drive).toBe(true);
    expect(insertedPayload!.offers_with_driver).toBe(true);
    expect(insertedPayload!.self_drive_price_per_day).toBe(2000);
    expect(insertedPayload!.with_driver_price_per_day).toBe(2987);
    expect(insertedPayload!.driver_notes).toBe('Fuel extra');
  });

  it('should completely omit car-specific driving fields when listing a non-car item', async () => {
    await createListing({
      title: 'Sony A7 IV Camera',
      description: 'Mirrorless camera body',
      category: 'cameras',
      subcategory: 'Mirrorless',
      price_per_day: 1500,
      security_deposit: 5000,
      location: 'Koramangala',
      city: 'Bengaluru',
      state: 'Karnataka',
      is_available: true,
      is_published: true,
    } as any);

    expect(insertedPayload).not.toBeNull();
    expect(insertedPayload!.category).toBe('cameras');
    expect('offers_self_drive' in insertedPayload!).toBe(false);
    expect('offers_with_driver' in insertedPayload!).toBe(false);
    expect('self_drive_price_per_day' in insertedPayload!).toBe(false);
    expect('with_driver_price_per_day' in insertedPayload!).toBe(false);
    expect('driver_notes' in insertedPayload!).toBe(false);
  });

  it('should completely omit car-specific fields for bikes even if legacy inputs exist', async () => {
    await createListing({
      title: 'Royal Enfield Hunter 350',
      description: 'City cruiser',
      category: 'bikes',
      subcategory: 'Cruiser',
      price_per_day: 800,
      security_deposit: 1000,
      offers_self_drive: true, // Accidental legacy input
      location: 'Bandra',
      city: 'Mumbai',
      state: 'Maharashtra',
      is_available: true,
      is_published: true,
    } as any);

    expect(insertedPayload).not.toBeNull();
    expect(insertedPayload!.category).toBe('bikes');
    expect('offers_self_drive' in insertedPayload!).toBe(false);
    expect('offers_with_driver' in insertedPayload!).toBe(false);
    expect('self_drive_price_per_day' in insertedPayload!).toBe(false);
    expect('with_driver_price_per_day' in insertedPayload!).toBe(false);
    expect('driver_notes' in insertedPayload!).toBe(false);
  });
});
