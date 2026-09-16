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


interface ChannelRegistryEntry {
  channel: ReturnType<typeof supabase.channel>
  refCount: number
  listeners: Set<(message: Record<string, unknown>) => void>
}

// Map to manage active channels, reference counts, and callbacks per channelKey
const activeChannels = new Map<string, ChannelRegistryEntry>()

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
  if (!supabaseUrl || !supabaseKey) return () => {}

  const channelKey = `conversation:${conversationId}`
  let entry = activeChannels.get(channelKey)

  if (entry) {
    // Increment reference count and add callback
    entry.refCount++
    entry.listeners.add(onMessage)
  } else {
    // Instantiate new shared channel with a set of callbacks
    const listeners = new Set<(message: Record<string, unknown>) => void>()
    listeners.add(onMessage)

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
            activeChannels.delete(channelKey)
            supabase.removeChannel(errEntry.channel)
          }
        }
      })

    entry = {
      channel,
      refCount: 1,
      listeners
    }
    activeChannels.set(channelKey, entry)
  }

  // Return scoped unsubscribe handler
  return () => {
    const currentEntry = activeChannels.get(channelKey)
    if (!currentEntry) return

    currentEntry.refCount--
    currentEntry.listeners.delete(onMessage)

    if (currentEntry.refCount <= 0) {
      supabase.removeChannel(currentEntry.channel)
      activeChannels.delete(channelKey)
    }
  }
}
