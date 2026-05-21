// src/hooks/useNotifications.ts
'use client';
import { useEffect, useState, useCallback, useRef } from 'react';
import { supabase } from '@/lib/supabase';
import { notificationService } from '@/services/notifications';
import type { Notification } from '@/types';

export function useNotifications(userId: string | undefined) {
  const [notifications, setNotifications] = useState<Notification[]>([]);
  const [unreadCount, setUnreadCount] = useState(0);
  const [loading, setLoading] = useState(true);
  const pollingIntervalRef = useRef<NodeJS.Timeout | null>(null);

  const fetchUnreadCount = useCallback(async () => {
    if (!userId) return;
    try {
      const count = await notificationService.getUnreadCount();
      setUnreadCount(count);
    } catch (err) {
      console.error('[useNotifications] fetchUnreadCount failure:', err);
    }
  }, [userId]);

  const fetchNotifications = useCallback(async () => {
    if (!userId) return;
    try {
      const data = await notificationService.getNotifications(0, 20);
      setNotifications(data.content as unknown as Notification[]);
      setUnreadCount(data.unreadCount);
    } catch (err) {
      console.error('[useNotifications] fetchNotifications failure:', err);
    } finally {
      setLoading(false);
    }
  }, [userId]);

  // Initial fetch and polling
  useEffect(() => {
    if (!userId) {
      setNotifications([]);
      setUnreadCount(0);
      setLoading(false);
      return;
    }

    fetchNotifications();

    // Set up polling for unread count every 30 seconds as requested
    pollingIntervalRef.current = setInterval(fetchUnreadCount, 30000);

    return () => {
      if (pollingIntervalRef.current) clearInterval(pollingIntervalRef.current);
    };
  }, [userId, fetchNotifications, fetchUnreadCount]);

  // Real-time channel fallback (Supabase Realtime is still great for instant updates)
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
        setNotifications(prev => [n, ...prev].slice(0, 20));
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
      await notificationService.markAllAsRead();
      setUnreadCount(0);
      setNotifications(prev => prev.map(n => ({ ...n, is_read: true, isRead: true } as any)));
    } catch (err) {
      console.error('[useNotifications] markAllRead failed:', err);
    }
  }, [userId]);

  const markAsRead = useCallback(async (id: string) => {
    try {
      await notificationService.markAsRead(id);
      setNotifications(prev => prev.map(n => n.id === id ? { ...n, is_read: true, isRead: true } as any : n));
      setUnreadCount(prev => Math.max(0, prev - 1));
    } catch (err) {
      console.error('[useNotifications] markAsRead failed:', err);
    }
  }, []);

  return { notifications, unreadCount, loading, markAllRead, markAsRead, refresh: fetchNotifications };
}
