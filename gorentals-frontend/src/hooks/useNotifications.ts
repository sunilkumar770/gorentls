// src/hooks/useNotifications.ts
'use client';
import { useEffect, useState, useCallback } from 'react';
import { supabase } from '@/lib/supabase';
import type { Notification } from '@/types';

export function useNotifications(userId: string | undefined) {
  const [notifications, setNotifications] = useState<Notification[]>([]);
  const [unreadCount, setUnreadCount] = useState(0);
  const [loading, setLoading] = useState(true);

  // Initial fetch from Supabase
  useEffect(() => {
    if (!userId) return;
    
    const fetchInitialData = async () => {
      try {
        const { data, error } = await supabase
          .from('notifications')
          .select('*')
          .eq('user_id', userId)
          .order('created_at', { ascending: false })
          .limit(20);
        
        if (error) throw error;
        const items = data || [];
        setNotifications(items as Notification[]);
        setUnreadCount(items.filter((n: any) => !n.is_read).length);
      } catch (err) {
        console.error('[useNotifications] Initial fetch failure:', err);
      } finally {
        setLoading(false);
      }
    };

    fetchInitialData();
  }, [userId]);

  // Real-time channel
  useEffect(() => {
    if (!userId) return;
    
    const channelName = `notifications:${userId}:${Math.random().toString(36).slice(2)}`;
    const channel = supabase.channel(channelName);

    channel
      .on('postgres_changes', {
        event: 'INSERT',
        schema: 'public',
        table: 'notifications',
        filter: `user_id=eq.${userId}`,
      }, (payload) => {
        const n = payload.new as Notification;
        setNotifications(prev => [n, ...prev]);
        if (!(n as any).is_read) setUnreadCount(c => c + 1);
      });

    channel.subscribe();

    return () => {
      supabase.removeChannel(channel);
    };
  }, [userId]);

  const markAllRead = useCallback(async () => {
    if (!userId) return;
    try {
      await supabase
        .from('notifications')
        .update({ is_read: true })
        .eq('user_id', userId)
        .eq('is_read', false);
      setUnreadCount(0);
      setNotifications(prev => prev.map(n => ({ ...n, is_read: true, isRead: true } as any)));
    } catch (err) {
      console.error('[useNotifications] markAllRead failed:', err);
    }
  }, [userId]);

  return { notifications, unreadCount, loading, markAllRead };
}
