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

export const supabase = createBrowserClient(supabaseUrl || 'https://placeholder.supabase.co', supabaseKey || 'placeholder', {
  realtime: {
    params: {
      eventsPerSecond: 10,
    },
  },
})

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


// Add a module-level Map to prevent duplicate channel creation
const activeChannels = new Map<string, ReturnType<typeof supabase.channel>>()

/**
 * Subscribes to real-time changes for a specific conversation.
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

  // Prevent duplicate subscriptions for the same conversation
  if (activeChannels.has(channelKey)) {
    console.warn(`[Realtime] Channel ${channelKey} already active, skipping duplicate.`)
    return () => {}
  }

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
        onMessage(payload.new)
      }
    )
    .subscribe((status) => {
      if (status === 'CHANNEL_ERROR') {
        console.error(`[Realtime] Channel ${channelKey} error, removing.`)
        activeChannels.delete(channelKey)
      }
    })

  activeChannels.set(channelKey, channel)

  return () => {
    supabase.removeChannel(channel)
    activeChannels.delete(channelKey)
  }
}
