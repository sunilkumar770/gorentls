import { createClient } from '@supabase/supabase-js'
import { createBrowserClient } from '@supabase/ssr'
import { cache } from 'react'

const supabaseUrl = process.env.NEXT_PUBLIC_SUPABASE_URL!
const supabaseKey = process.env.NEXT_PUBLIC_SUPABASE_ANON_KEY!

if (!supabaseUrl || !supabaseKey) {
  // In dev/build, we might not have these yet, but we shouldn't crash unless they are used.
  console.warn('Supabase environment variables are missing. Realtime features will be disabled.')
}

export const isSupabaseConfigured = 
  !!supabaseUrl && 
  !!supabaseKey && 
  supabaseUrl !== 'https://placeholder.supabase.co' && 
  supabaseKey !== 'placeholder-anon-key' &&
  supabaseKey !== 'placeholder';

const realtimeConfig =
  typeof window !== 'undefined' && typeof WebSocket !== 'undefined'
    ? {
        realtime: {
          params: {
            eventsPerSecond: 10,
          },
        },
      }
    : undefined;

export const supabase = createBrowserClient(
  supabaseUrl || 'https://placeholder.supabase.co',
  supabaseKey || 'placeholder',
  realtimeConfig
)

// RSC request-scoped client singleton cache
export const getSupabaseServerClientCached = cache((token: string) => {
  const url = supabaseUrl || 'https://placeholder.supabase.co';
  const key = supabaseKey || 'placeholder';
  return createClient(url, key, {
    global: {
      headers: {
        Authorization: `Bearer ${token}`
      }
    }
  });
});

// Non-cached version for Server Actions and API Route Handlers
export const getSupabaseServerClient = (token: string) => {
  const url = supabaseUrl || 'https://placeholder.supabase.co';
  const key = supabaseKey || 'placeholder';
  return createClient(url, key, {
    global: {
      headers: {
        Authorization: `Bearer ${token}`
      }
    }
  });
};

/**
 * Administrative Supabase client using SUPABASE_SERVICE_ROLE_KEY.
 * Bypasses Row Level Security (RLS) for server-side administrative operations,
 * background cron jobs, and webhook processors.
 */
export function getSupabaseAdminClient() {
  const url = process.env.NEXT_PUBLIC_SUPABASE_URL || supabaseUrl || 'https://placeholder.supabase.co';
  const serviceKey = process.env.SUPABASE_SERVICE_ROLE_KEY;
  if (!serviceKey) {
    throw new Error('CRITICAL: SUPABASE_SERVICE_ROLE_KEY is missing. Cannot execute admin operations.');
  }
  return createClient(url, serviceKey, {
    auth: {
      persistSession: false,
      autoRefreshToken: false,
    },
  });
}


export interface ChannelRegistryEntry {
  channel: ReturnType<typeof supabase.channel>
  refCount: number
  listeners: Set<(data: any) => void>
  errorListeners?: Set<(error: any) => void>
}

// Map to manage active channels, reference counts, and callbacks per channelKey
export const activeChannels = new Map<string, ChannelRegistryEntry>()

/**
 * Defensively cleans up and purges any stale channel from RealtimeClient internal cache
 * before creating or re-subscribing on the same topic.
 */
function purgeStaleChannel(channelKey: string) {
  try {
    const getChannels = (supabase as any)?.getChannels
    if (typeof getChannels === 'function') {
      const existingChannels = getChannels.call(supabase) || []
      const staleChannel = existingChannels.find(
        (c: any) => c.topic === channelKey || c.topic === `realtime:${channelKey}`
      )
      if (staleChannel) {
        if (typeof staleChannel.teardown === 'function') {
          staleChannel.teardown()
        }
        const realtime = (supabase as any)?.realtime
        if (realtime && Array.isArray(realtime.channels)) {
          realtime.channels = realtime.channels.filter(
            (c: any) => c !== staleChannel && c.topic !== staleChannel.topic
          )
        }
        try {
          supabase.removeChannel(staleChannel)
        } catch (e) {
          console.warn(`[Realtime] Failed to remove stale channel for ${channelKey}:`, e)
        }
      }
    }
  } catch (e) {
    console.warn('[Realtime] Stale channel inspection failed:', e)
  }
}

/**
 * Synchronously removes channel from RealtimeClient cache and invokes removeChannel.
 */
function cleanupChannelEntry(channelKey: string, currentEntry: ChannelRegistryEntry) {
  activeChannels.delete(channelKey)
  try {
    const chan = currentEntry.channel
    const realtime = (supabase as any)?.realtime
    if (realtime && Array.isArray(realtime.channels)) {
      realtime.channels = realtime.channels.filter(
        (c: any) => c !== chan && c.topic !== chan?.topic
      )
    }
    supabase.removeChannel(chan)
  } catch (e) {
    console.warn(`[Realtime] Error removing channel ${channelKey}:`, e)
  }
}

/**
 * Subscribes to real-time changes for a specific conversation.
 * Manages channel sharing via reference counting to avoid duplicate sockets and premature teardowns.
 * 
 * @param conversationId The UUID of the conversation
 * @param onMessage Callback function for new messages
 * @returns An unsubscribe function
 */
export function subscribeToConversation(
  conversationId: string,
  onMessage: (message: Record<string, unknown>) => void
) {
  const url = process.env.NEXT_PUBLIC_SUPABASE_URL || supabaseUrl
  const key = process.env.NEXT_PUBLIC_SUPABASE_ANON_KEY || supabaseKey
  if ((!url || !key) && process.env.NODE_ENV !== 'test') return () => {}

  const channelKey = `conversation:${conversationId}`
  let entry = activeChannels.get(channelKey)

  if (entry) {
    // Increment reference count and add callback
    entry.refCount++
    entry.listeners.add(onMessage)
  } else {
    purgeStaleChannel(channelKey)

    // Instantiate new shared channel with a set of callbacks
    const listeners = new Set<(data: any) => void>()
    listeners.add(onMessage)

    try {
      const channel = supabase
        .channel(channelKey)
        .on(
          'postgres_changes',
          {
            event: 'INSERT',
            schema: 'public',
            table: 'messages',
            filter: `conversation_id=eq.${conversationId}`,
          },
          (payload: any) => {
            const currentEntry = activeChannels.get(channelKey)
            if (currentEntry) {
              currentEntry.listeners.forEach((listener) => {
                try {
                  listener(payload.new)
                } catch (err) {
                  console.error('[Realtime] Listener callback error:', err)
                }
              })
            }
          }
        )
        .subscribe((status) => {
          if (status === 'CHANNEL_ERROR') {
            console.error(`[Realtime] Channel ${channelKey} error, tearing down registration.`)
            const errEntry = activeChannels.get(channelKey)
            if (errEntry) {
              cleanupChannelEntry(channelKey, errEntry)
            }
          }
        })

      entry = {
        channel,
        refCount: 1,
        listeners
      }
      activeChannels.set(channelKey, entry)
    } catch (err) {
      console.error(`[Realtime] Failed to initialize channel ${channelKey}:`, err)
      return () => {}
    }
  }

  // Return scoped unsubscribe handler
  return () => {
    const currentEntry = activeChannels.get(channelKey)
    if (!currentEntry) return

    currentEntry.refCount--
    currentEntry.listeners.delete(onMessage)

    if (currentEntry.refCount <= 0) {
      cleanupChannelEntry(channelKey, currentEntry)
    }
  }
}

/**
 * Subscribes to real-time changes for owner bookings.
 * Manages channel sharing via reference counting to avoid duplicate sockets,
 * mount collisions, and premature teardowns.
 *
 * @param userId The UUID of the owner (or user identifier)
 * @param onBookingEvent Callback function for booking events
 * @param onError Optional callback function for channel errors / initialization failures
 * @returns An unsubscribe function
 */
export function subscribeToOwnerBookings(
  userId: string,
  onBookingEvent: (payload: any) => void,
  onError?: (error: any) => void
): () => void {
  const url = process.env.NEXT_PUBLIC_SUPABASE_URL || supabaseUrl
  const key = process.env.NEXT_PUBLIC_SUPABASE_ANON_KEY || supabaseKey
  if ((!url || !key) && process.env.NODE_ENV !== 'test') return () => {}

  const cleanUserId = userId?.trim() || 'anon'
  const channelKey = `owner-bookings-${cleanUserId}`
  let entry = activeChannels.get(channelKey)

  if (entry) {
    // Increment reference count and add callbacks
    entry.refCount++
    entry.listeners.add(onBookingEvent)
    if (onError) {
      if (!entry.errorListeners) entry.errorListeners = new Set()
      entry.errorListeners.add(onError)
    }
  } else {
    // Defensive check: purge any stale channel before re-creating
    purgeStaleChannel(channelKey)

    // Instantiate new shared channel with a set of callbacks
    const listeners = new Set<(data: any) => void>()
    listeners.add(onBookingEvent)
    const errorListeners = new Set<(error: any) => void>()
    if (onError) errorListeners.add(onError)

    try {
      const channel = supabase
        .channel(channelKey)
        .on(
          'postgres_changes',
          {
            event: '*',
            schema: 'public',
            table: 'bookings',
          },
          (payload: any) => {
            const currentEntry = activeChannels.get(channelKey)
            if (currentEntry) {
              currentEntry.listeners.forEach((listener) => {
                try {
                  listener(payload)
                } catch (err) {
                  console.error('[Realtime] Owner bookings listener callback error:', err)
                }
              })
            }
          }
        )

      channel.subscribe((status) => {
        if (status === 'CHANNEL_ERROR' || status === 'TIMED_OUT') {
          console.error(`[Realtime] Channel ${channelKey} status: ${status}, tearing down registration.`)
          const errEntry = activeChannels.get(channelKey)
          if (errEntry) {
            errEntry.errorListeners?.forEach((errCb) => {
              try {
                errCb(status)
              } catch (e) {
                console.warn('[Realtime] Error listener callback failed:', e)
              }
            })
            cleanupChannelEntry(channelKey, errEntry)
          }
        }
      })

      entry = {
        channel,
        refCount: 1,
        listeners,
        errorListeners
      }
      activeChannels.set(channelKey, entry)
    } catch (err) {
      console.error(`[Realtime] Failed to initialize channel ${channelKey}:`, err)
      onError?.(err)
      return () => {}
    }
  }

  // Return scoped unsubscribe handler
  return () => {
    const currentEntry = activeChannels.get(channelKey)
    if (!currentEntry) return

    currentEntry.refCount--
    currentEntry.listeners.delete(onBookingEvent)
    if (onError && currentEntry.errorListeners) {
      currentEntry.errorListeners.delete(onError)
    }

    if (currentEntry.refCount <= 0) {
      cleanupChannelEntry(channelKey, currentEntry)
    }
  }
}
