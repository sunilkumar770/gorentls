// src/context/ChatContext.tsx
// Global Supabase Real-time manager + unread badge state.

'use client';

import {
  createContext, useContext, useEffect,
  useState, useCallback, useRef,
} from 'react';
import { usePathname } from 'next/navigation';
import { useAuth } from '@/hooks/useAuth';
import { supabase } from '@/lib/supabase';
import { getConversations } from '@/services/messages';

interface ChatContextType {
  totalUnread:   number;
  refreshUnread: () => Promise<void>;
}

const ChatContext = createContext<ChatContextType>({
  totalUnread:   0,
  refreshUnread: async () => {},
});

export function ChatProvider({ children }: { children: React.ReactNode }) {
  const { user } = useAuth();
  const [totalUnread, setTotalUnread] = useState(0);
  const pathname = usePathname();
  const isDashboard = pathname ? (pathname.startsWith('/dashboard') || pathname.startsWith('/owner')) : false;

  const channelRef = useRef<any>(null);
  const debounceRef = useRef<ReturnType<typeof setTimeout> | null>(null);

  // Core: fetch unread count from API
  const refreshUnread = useCallback(async (): Promise<void> => {
    if (!user?.id) { setTotalUnread(0); return; }
    try {
      const convs = await getConversations();
      const total = convs.reduce((sum, c) => {
        const mine = String(user.id) === String(c.ownerId) ? c.ownerUnread : c.renterUnread;
        return sum + (mine ?? 0);
      }, 0);
      setTotalUnread(total);
    } catch {
      // Keep last known value
    }
  }, [user]);

  // Debounced refresh
  const scheduleRefresh = useCallback(() => {
    if (debounceRef.current) clearTimeout(debounceRef.current);
    debounceRef.current = setTimeout(refreshUnread, 500);
  }, [refreshUnread]);

  useEffect(() => {
    if (!user?.id) {
      if (channelRef.current) {
        supabase.removeChannel(channelRef.current);
        channelRef.current = null;
      }
      if (debounceRef.current) clearTimeout(debounceRef.current);
      setTotalUnread(0);
      return;
    }

    // 1. Initial fetch
    if (!isDashboard) {
      refreshUnread();
    }

    // 2. Setup real-time listener for conversations where the user is a participant
    const channel = supabase
      .channel(`inbox:${user.id}`)
      .on(
        'postgres_changes',
        {
          event: '*',
          schema: 'public',
          table: 'conversations',
          filter: `owner_id=eq.${user.id}`,
        },
        () => {
          scheduleRefresh();
        }
      )
      .on(
        'postgres_changes',
        {
          event: '*',
          schema: 'public',
          table: 'conversations',
          filter: `renter_id=eq.${user.id}`,
        },
        () => {
          scheduleRefresh();
        }
      )
      .subscribe();

    channelRef.current = channel;

    return () => {
      if (channelRef.current) {
        supabase.removeChannel(channelRef.current);
        channelRef.current = null;
      }
      if (debounceRef.current) clearTimeout(debounceRef.current);
    };
  }, [user?.id, refreshUnread, scheduleRefresh, isDashboard]);

  return (
    <ChatContext.Provider value={{ totalUnread, refreshUnread }}>
      {children}
    </ChatContext.Provider>
  );
}

export const useChat = () => useContext(ChatContext);
