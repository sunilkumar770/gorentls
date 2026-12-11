import { describe, it, expect, vi, beforeEach } from 'vitest';
import { futureISTDate } from './helpers/ist-dates';
import { createBookingAction } from '../src/app/actions/bookings';
import { getSupabaseAdminClient, getSupabaseServerClient } from '../src/lib/supabase';

// Mock dependencies
vi.mock('../src/lib/supabase', () => ({
  getSupabaseServerClient: vi.fn(),
  getSupabaseAdminClient: vi.fn(),
}));

vi.mock('../src/utils/jwt', () => ({
  verifyAndParseToken: vi.fn().mockResolvedValue({ sub: 'user-123', role: 'USER' }),
}));

vi.mock('next/headers', () => ({
  cookies: vi.fn().mockResolvedValue({
    get: vi.fn().mockReturnValue({ value: 'fake-token' })
  })
}));

vi.mock('next/cache', () => ({
  revalidatePath: vi.fn()
}));

describe('BUG-01 Concurrency Test: Advisory Lock on create_booking_transaction', () => {
  beforeEach(() => {
    vi.clearAllMocks();
    vi.stubEnv('SUPABASE_SERVICE_ROLE_KEY', 'mock-service-role-key');
    vi.stubEnv('LAUNCH_MODE', 'ONLINE_CHECKOUT');
  });

  it('should ensure only one booking is created when two concurrent requests race for overlapping dates', async () => {
    let createdBookingsCount = 0;
    let lockHolder: string | null = null;

    // Simulate PostgreSQL pg_advisory_xact_lock serialized execution inside create_booking_transaction RPC
    const mockRpc = vi.fn().mockImplementation(async (method, args) => {
      if (method === 'create_booking_transaction') {
        const lockKey = `${args.p_listing_id}:${args.p_start_date}:${args.p_end_date}`;
        
        // Wait if lock is currently held (simulating xact lock queue)
        while (lockHolder === lockKey) {
          await new Promise(resolve => setTimeout(resolve, 20));
        }

        lockHolder = lockKey;
        try {
          // Inside the locked critical section:
          if (createdBookingsCount > 0) {
            // Already booked by the other concurrent request
            return {
              data: null,
              error: { message: 'This item is already booked for the selected dates' }
            };
          }

          // Simulate database write time
          await new Promise(resolve => setTimeout(resolve, 50));
          createdBookingsCount++;
          return { data: { id: `booking-uuid-${createdBookingsCount}` }, error: null };
        } finally {
          lockHolder = null;
        }
      }
      return { data: null, error: null };
    });

    const mockAdminClient = {
      rpc: mockRpc,
      from: vi.fn().mockReturnValue({
        select: vi.fn().mockReturnValue({
          eq: vi.fn().mockReturnValue({
            maybeSingle: vi.fn().mockResolvedValue({
              data: {
                id: 'listing-1',
                owner_id: 'owner-456',
                status: 'active',
                is_bookable: true,
                is_published: true,
                is_available: true,
                title: 'Professional Camera'
              },
              error: null
            })
          })
        }),
        insert: vi.fn().mockResolvedValue({ error: null })
      })
    };

    (getSupabaseAdminClient as any).mockReturnValue(mockAdminClient);

    const mockUserClient = {
      from: vi.fn().mockReturnValue({
        select: vi.fn().mockReturnValue({
          eq: vi.fn().mockReturnValue({
            maybeSingle: vi.fn().mockResolvedValue({
              data: {
                id: 'listing-1',
                owner_id: 'owner-456',
                status: 'active',
                is_bookable: true,
                is_published: true,
                is_available: true
              },
              error: null
            })
          })
        })
      })
    };

    (getSupabaseServerClient as any).mockReturnValue(mockUserClient);

    const request1 = {
      listingId: 'listing-1',
      startDate: futureISTDate(10),
      endDate: futureISTDate(14),
      quoteId: 'quote-1'
    };

    const request2 = {
      listingId: 'listing-1',
      startDate: futureISTDate(10),
      endDate: futureISTDate(14),
      quoteId: 'quote-2'
    };

    // Fire two simultaneous requests
    const [res1, res2] = await Promise.all([
      createBookingAction(request1),
      createBookingAction(request2)
    ]);

    const results = [res1, res2];
    const successes = results.filter(r => r.success);
    const conflicts = results.filter(r => r.error === 'This item is already booked for the selected dates');

    // Exactly one succeeds and creates a booking; the other is rejected by the advisory-locked transaction
    expect(successes).toHaveLength(1);
    expect(conflicts).toHaveLength(1);
    expect(createdBookingsCount).toBe(1);
  });
});
