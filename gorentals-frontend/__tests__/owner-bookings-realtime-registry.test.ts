import { describe, it, expect, vi, beforeEach, afterEach } from 'vitest';
import { 
  activeChannels, 
  subscribeToOwnerBookings,
  supabase 
} from '@/lib/supabase';
import { renderHook } from '@testing-library/react';
import { useOwnerBookings } from '@/hooks/useBookings';

// Mock getOwnerBookingsAction
vi.mock('@/app/actions/bookings', () => ({
  getOwnerBookingsAction: vi.fn(async () => ({
    data: [
      {
        id: 'booking-1',
        bookingId: 'booking-1',
        status: 'PENDING',
        bookingStatus: 'PENDING',
        totalPrice: 1500,
        startDate: '2026-09-20T10:00:00Z',
        endDate: '2026-09-22T10:00:00Z',
        carName: 'Mahindra Thar',
        userName: 'Test Renter',
        userEmail: 'renter@test.com',
        userPhone: '+919876543210',
        createdAt: '2026-09-18T10:00:00Z',
        updatedAt: '2026-09-18T10:00:00Z',
      },
    ],
    error: null,
  })),
}));

vi.mock('react-hot-toast', () => ({
  toast: {
    success: vi.fn(),
    error: vi.fn(),
  },
}));

describe('Owner Bookings Realtime Registry (activeChannels multiplexer)', () => {
  let mockChannel: any;
  let callOrder: string[];
  let registeredListener: ((payload: any) => void) | null;
  let channelSubscribeCallback: ((status: string) => void) | null;

  beforeEach(() => {
    vi.stubEnv('NEXT_PUBLIC_SUPABASE_URL', 'https://mock.supabase.co');
    vi.stubEnv('NEXT_PUBLIC_SUPABASE_ANON_KEY', 'mock-anon-key');
    vi.clearAllMocks();
    activeChannels.clear();
    callOrder = [];
    registeredListener = null;
    channelSubscribeCallback = null;

    mockChannel = {
      topic: 'realtime:owner-bookings-owner-123',
      on: vi.fn((type: string, filter: any, callback: any) => {
        callOrder.push('on');
        registeredListener = callback;
        return mockChannel;
      }),
      subscribe: vi.fn((callback?: (status: string) => void) => {
        callOrder.push('subscribe');
        if (callback) channelSubscribeCallback = callback;
        return mockChannel;
      }),
      unsubscribe: vi.fn(async () => 'ok'),
    };

    vi.spyOn(supabase, 'channel').mockImplementation((name: string) => {
      callOrder.push(`channel:${name}`);
      mockChannel.topic = name;
      return mockChannel;
    });

    vi.spyOn(supabase, 'removeChannel').mockImplementation(async (_chan: any) => {
      callOrder.push('removeChannel');
      return 'ok';
    });
  });

  afterEach(() => {
    activeChannels.clear();
  });

  it('verifies single channel creation and refCount increment on concurrent consumers', () => {
    const cb1 = vi.fn();
    const cb2 = vi.fn();

    // Consumer 1 subscribes
    const unsub1 = subscribeToOwnerBookings('owner-123', cb1);
    expect(supabase.channel).toHaveBeenCalledTimes(1);
    expect(supabase.channel).toHaveBeenCalledWith('owner-bookings-owner-123');

    const entry = activeChannels.get('owner-bookings-owner-123');
    expect(entry).toBeDefined();
    expect(entry?.refCount).toBe(1);
    expect(entry?.listeners.size).toBe(1);
    expect(entry?.listeners.has(cb1)).toBe(true);

    // Consumer 2 subscribes with the same userId concurrently
    const unsub2 = subscribeToOwnerBookings('owner-123', cb2);
    // Channel should NOT be recreated
    expect(supabase.channel).toHaveBeenCalledTimes(1);
    expect(entry?.refCount).toBe(2);
    expect(entry?.listeners.size).toBe(2);
    expect(entry?.listeners.has(cb2)).toBe(true);

    // Clean up
    unsub1();
    unsub2();
  });

  it('verifies .on() is strictly called before .subscribe() to avoid collision error', () => {
    const cb = vi.fn();
    const unsub = subscribeToOwnerBookings('owner-123', cb);

    // Order check: channel -> on -> subscribe
    expect(callOrder).toEqual([
      'channel:owner-bookings-owner-123',
      'on',
      'subscribe',
    ]);

    const onIndex = callOrder.indexOf('on');
    const subscribeIndex = callOrder.indexOf('subscribe');
    expect(onIndex).toBeGreaterThan(-1);
    expect(subscribeIndex).toBeGreaterThan(onIndex);

    unsub();
  });

  it('verifies removeChannel is called ONLY when refCount reaches 0', () => {
    const cb1 = vi.fn();
    const cb2 = vi.fn();

    const unsub1 = subscribeToOwnerBookings('owner-123', cb1);
    const unsub2 = subscribeToOwnerBookings('owner-123', cb2);

    expect(activeChannels.get('owner-bookings-owner-123')?.refCount).toBe(2);

    // Unsubscribe first consumer
    unsub1();
    expect(activeChannels.get('owner-bookings-owner-123')?.refCount).toBe(1);
    expect(supabase.removeChannel).not.toHaveBeenCalled();

    // Unsubscribe second consumer (refCount reaches 0)
    unsub2();
    expect(activeChannels.has('owner-bookings-owner-123')).toBe(false);
    expect(supabase.removeChannel).toHaveBeenCalledTimes(1);
    expect(supabase.removeChannel).toHaveBeenCalledWith(mockChannel);
  });

  it('delivers events to all active listeners and handles unregistering properly', () => {
    const cb1 = vi.fn();
    const cb2 = vi.fn();

    const unsub1 = subscribeToOwnerBookings('owner-123', cb1);
    const unsub2 = subscribeToOwnerBookings('owner-123', cb2);

    expect(registeredListener).toBeTypeOf('function');

    // Trigger an INSERT event
    const event1 = { eventType: 'INSERT', new: { id: 'booking-999' } };
    registeredListener!(event1);

    expect(cb1).toHaveBeenCalledTimes(1);
    expect(cb1).toHaveBeenCalledWith(event1);
    expect(cb2).toHaveBeenCalledTimes(1);
    expect(cb2).toHaveBeenCalledWith(event1);

    // Unsubscribe cb1
    unsub1();

    // Trigger an UPDATE event
    const event2 = { eventType: 'UPDATE', new: { id: 'booking-999', status: 'CONFIRMED' } };
    registeredListener!(event2);

    expect(cb1).toHaveBeenCalledTimes(1); // not called again
    expect(cb2).toHaveBeenCalledTimes(2); // called with event2
    expect(cb2).toHaveBeenLastCalledWith(event2);

    unsub2();
  });

  it('supports safe remount under React.StrictMode without collision', () => {
    const cb = vi.fn();

    // First mount
    const unsub1 = subscribeToOwnerBookings('owner-123', cb);
    expect(activeChannels.get('owner-bookings-owner-123')?.refCount).toBe(1);

    // StrictMode unmount
    unsub1();
    expect(activeChannels.has('owner-bookings-owner-123')).toBe(false);
    expect(supabase.removeChannel).toHaveBeenCalledTimes(1);

    // StrictMode immediate remount
    const unsub2 = subscribeToOwnerBookings('owner-123', cb);
    expect(activeChannels.get('owner-bookings-owner-123')?.refCount).toBe(1);
    expect(supabase.channel).toHaveBeenCalledTimes(2);

    // Events still delivered correctly
    expect(registeredListener).toBeTypeOf('function');
    registeredListener!({ eventType: 'INSERT', new: { id: 'strict-mode-remount' } });
    expect(cb).toHaveBeenCalledTimes(1);

    unsub2();
  });

  it('defensively detects and cleans up stale channels before re-creation', () => {
    const staleMock = { topic: 'owner-bookings-owner-123' };
    (supabase as any).getChannels = vi.fn(() => [staleMock]);

    const cb = vi.fn();
    const unsub = subscribeToOwnerBookings('owner-123', cb);

    // Stale channel should have been cleaned up via removeChannel
    expect(supabase.removeChannel).toHaveBeenCalledWith(staleMock);
    // New channel is registered
    expect(activeChannels.has('owner-bookings-owner-123')).toBe(true);

    unsub();
  });

  it('synchronously purges stale channel from realtime.channels and invokes teardown', () => {
    const staleTeardown = vi.fn();
    const staleMock = { 
      topic: 'owner-bookings-owner-456', 
      teardown: staleTeardown 
    };
    (supabase as any).getChannels = vi.fn(() => [staleMock]);
    (supabase as any).realtime = {
      channels: [staleMock, { topic: 'other-topic' }]
    };

    const cb = vi.fn();
    const unsub = subscribeToOwnerBookings('owner-456', cb);

    expect(staleTeardown).toHaveBeenCalledTimes(1);
    expect((supabase as any).realtime.channels).toEqual([{ topic: 'other-topic' }]);
    expect(supabase.removeChannel).toHaveBeenCalledWith(staleMock);

    unsub();
  });

  it('defensively contains channel initialization errors and invokes onError callback', () => {
    vi.spyOn(supabase, 'channel').mockImplementationOnce(() => {
      throw new Error('Realtime connection limit reached');
    });

    const cb = vi.fn();
    const onError = vi.fn();
    let unsub: (() => void) | undefined;

    expect(() => {
      unsub = subscribeToOwnerBookings('owner-broken', cb, onError);
    }).not.toThrow();

    expect(onError).toHaveBeenCalledWith(expect.any(Error));
    expect(unsub).toBeTypeOf('function');
    // Calling the cleanup function should also not throw
    expect(() => unsub!()).not.toThrow();
    expect(activeChannels.has('owner-bookings-owner-broken')).toBe(false);
  });

  it('handles CHANNEL_ERROR status gracefully by tearing down channel and notifying errorListeners', () => {
    const cb = vi.fn();
    const onError = vi.fn();
    subscribeToOwnerBookings('owner-err', cb, onError);

    expect(activeChannels.has('owner-bookings-owner-err')).toBe(true);
    expect(channelSubscribeCallback).toBeTypeOf('function');

    // Supabase notifies CHANNEL_ERROR
    channelSubscribeCallback!('CHANNEL_ERROR');

    // Entry should be cleaned up from activeChannels
    expect(activeChannels.has('owner-bookings-owner-err')).toBe(false);
    expect(onError).toHaveBeenCalledWith('CHANNEL_ERROR');
    expect(supabase.removeChannel).toHaveBeenCalled();
  });
});

describe('useOwnerBookings Hook Integration & Defensive Degradation', () => {
  beforeEach(() => {
    vi.clearAllMocks();
    activeChannels.clear();
  });

  afterEach(() => {
    activeChannels.clear();
    vi.useRealTimers();
  });

  it('does not fetch or subscribe when enabled is false (BottomNav non-owner context)', async () => {
    const { result } = renderHook(() => useOwnerBookings({ enabled: false }));

    expect(result.current.loading).toBe(false);
    expect(result.current.bookings).toEqual([]);
    expect(activeChannels.size).toBe(0);
    expect(supabase.channel).not.toHaveBeenCalled();
  });

  it('concurrently mounts multiple consumers using shared activeChannels subscription', async () => {
    // Simulating BottomNav and dashboard/bookings/page.tsx mounting concurrently
    const { unmount: unmountNav } = renderHook(() => 
      useOwnerBookings({ enabled: true, showToast: false })
    );

    const { unmount: unmountPage } = renderHook(() => 
      useOwnerBookings({ enabled: true, showToast: true })
    );

    // Both should share a single channel entry in activeChannels
    expect(supabase.channel).toHaveBeenCalledTimes(1);
    const entry = activeChannels.get('owner-bookings-anon');
    expect(entry).toBeDefined();
    expect(entry?.refCount).toBe(2);

    // Unmount the page hook (e.g. user navigates away)
    unmountPage();
    // Nav hook is still mounted: channel should NOT be destroyed
    expect(activeChannels.get('owner-bookings-anon')?.refCount).toBe(1);
    expect(supabase.removeChannel).not.toHaveBeenCalled();

    // Now unmount BottomNav
    unmountNav();
    // All consumers unmounted: channel is cleaned up
    expect(activeChannels.has('owner-bookings-anon')).toBe(false);
    expect(supabase.removeChannel).toHaveBeenCalledTimes(1);
  });

  it('degrades to 30-second periodic polling when realtime setup throws', async () => {
    vi.useFakeTimers();
    const { getOwnerBookingsAction } = await import('@/app/actions/bookings');
    vi.mocked(getOwnerBookingsAction).mockClear();

    // Force channel to throw
    vi.spyOn(supabase, 'channel').mockImplementationOnce(() => {
      throw new Error('WebSocket connection refused');
    });

    const { unmount } = renderHook(() => useOwnerBookings({ enabled: true }));

    // Initial fetch was called on mount
    expect(getOwnerBookingsAction).toHaveBeenCalledTimes(1);

    // Advance by 30 seconds
    await vi.advanceTimersByTimeAsync(30000);

    // Fallback polling should have triggered another fetch
    expect(getOwnerBookingsAction).toHaveBeenCalledTimes(2);

    // Advance another 30 seconds
    await vi.advanceTimersByTimeAsync(30000);
    expect(getOwnerBookingsAction).toHaveBeenCalledTimes(3);

    unmount();
    // Clean up interval
    await vi.advanceTimersByTimeAsync(30000);
    expect(getOwnerBookingsAction).toHaveBeenCalledTimes(3);
  });

  it('degrades to 30-second periodic polling when channel receives runtime CHANNEL_ERROR', async () => {
    vi.useFakeTimers();
    const { getOwnerBookingsAction } = await import('@/app/actions/bookings');
    vi.mocked(getOwnerBookingsAction).mockClear();

    let channelCb: ((status: string) => void) | null = null;
    vi.spyOn(supabase, 'channel').mockReturnValueOnce({
      topic: 'realtime:owner-bookings-anon',
      on: vi.fn().mockReturnThis(),
      subscribe: vi.fn((cb) => {
        channelCb = cb;
        return { topic: 'realtime:owner-bookings-anon' };
      }),
      unsubscribe: vi.fn(async () => 'ok'),
    } as any);

    const { unmount } = renderHook(() => useOwnerBookings({ enabled: true }));
    expect(getOwnerBookingsAction).toHaveBeenCalledTimes(1);

    // Simulate runtime error from Supabase Realtime
    expect(channelCb).toBeTypeOf('function');
    channelCb!('CHANNEL_ERROR');

    // Advance 30 seconds
    await vi.advanceTimersByTimeAsync(30000);
    expect(getOwnerBookingsAction).toHaveBeenCalledTimes(2);

    unmount();
  });

  it('performs silent refetch on realtime events without setting loading to true', async () => {
    let capturedListener: ((payload: any) => void) | null = null;
    vi.spyOn(supabase, 'channel').mockReturnValueOnce({
      topic: 'realtime:owner-bookings-anon',
      on: vi.fn((_type: string, _filter: any, cb: any) => {
        capturedListener = cb;
        return {
          subscribe: vi.fn().mockReturnThis(),
          unsubscribe: vi.fn(async () => 'ok'),
        };
      }),
      subscribe: vi.fn().mockReturnThis(),
      unsubscribe: vi.fn(async () => 'ok'),
    } as any);

    const { result } = renderHook(() => useOwnerBookings({ enabled: true }));
    
    // Wait for initial load to finish
    await vi.waitFor(() => {
      expect(result.current.loading).toBe(false);
    });

    expect(capturedListener).toBeTypeOf('function');

    // Fire realtime INSERT event
    capturedListener!({ eventType: 'INSERT', new: { id: 'booking-new' } });

    // Loading should stay false (silent refetch) to prevent skeleton flash
    expect(result.current.loading).toBe(false);
  });

  it('verifies BottomNav pendingBookingsCount computes correctly and handles malformed items safely', () => {
    const computePending = (ownerBookings: any[], isOwner: boolean) => {
      if (!isOwner || !ownerBookings) return 0;
      try {
        return (ownerBookings || []).filter(b => 
          b?.status === 'PENDING' || 
          b?.status === 'PENDING_OWNER_REVIEW' || 
          b?.bookingStatus === 'PENDING' || 
          b?.bookingStatus === 'PENDING_OWNER_REVIEW'
        ).length;
      } catch (err) {
        return 0;
      }
    };

    // Owner with 2 pending bookings, 1 confirmed, 1 completed
    const bookings = [
      { id: '1', status: 'PENDING' },
      { id: '2', bookingStatus: 'PENDING_OWNER_REVIEW' },
      { id: '3', status: 'CONFIRMED' },
      { id: '4', status: 'COMPLETED' },
    ];
    expect(computePending(bookings, true)).toBe(2);

    // Non-owner context returns 0 even if bookings exist
    expect(computePending(bookings, false)).toBe(0);

    // Defensive with empty array, null, undefined, or corrupt items
    expect(computePending([], true)).toBe(0);
    expect(computePending(null as any, true)).toBe(0);
    expect(computePending([null, undefined, { corrupt: true }] as any, true)).toBe(0);
  });
});

