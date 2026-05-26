// src/hooks/useNotifications.ts
'use client';

import { useEffect, useState, useCallback } from 'react';
import { usePathname } from 'next/navigation';
import { supabase } from '@/lib/supabase';
import { notificationService } from '@/services/notifications';
import type { Notification, NotificationType } from '@/types';

export function useNotifications(userId: string | undefined) {
  const pathname = usePathname();
  const isDashboard = pathname ? (pathname.startsWith('/dashboard') || pathname.startsWith('/owner')) : false;
  const [notifications, setNotifications] = useState<Notification[]>([]);
  const [unreadCount, setUnreadCount] = useState(0);
  const [loading, setLoading] = useState(true);

  // ── Query Supabase directly for unread count (Instant: ~10ms, no Render calls) ──
  const fetchUnreadCountDirect = useCallback(async () => {
    if (!userId) return;
    try {
      const { count, error } = await supabase
        .from('notifications')
        .select('*', { count: 'exact', head: true })
        .eq('user_id', userId)
        .eq('is_read', false);

      if (error) throw error;
      setUnreadCount(count || 0);
    } catch (err) {
      console.warn('[useNotifications] Supabase unread count query failed:', err);
    }
  }, [userId]);

  // ── Fetches notifications on demand (direct from Supabase) ──
  const fetchNotifications = useCallback(async () => {
    if (!userId) return;
    try {
      setLoading(true);
      const data = await notificationService.getNotifications(0, 20);
      setNotifications(data.content);
      setUnreadCount(data.unreadCount);
    } catch (err) {
      console.error('[useNotifications] fetchNotifications failure:', err);
    } finally {
      setLoading(false);
    }
  }, [userId]);

  // ── Mount Effect: Fetch ONLY the unread count via Supabase (Zero cold starts) ──
  useEffect(() => {
    if (!userId) {
      setNotifications([]);
      setUnreadCount(0);
      setLoading(false);
      return;
    }

    if (isDashboard) {
      setLoading(false);
      return;
    }

    fetchUnreadCountDirect().finally(() => {
      setLoading(false);
    });
  }, [userId, fetchUnreadCountDirect, isDashboard]);

  // ── Real-time Supabase Postgres Changes Channel (Live Badge & Feed Updates) ──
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
        const raw = payload.new as {
          id: string | number;
          user_id: string;
          title?: string;
          message?: string;
          type?: NotificationType;
          is_read?: boolean;
          link?: string;
          created_at?: string;
        };
        const n: Notification = {
          id:        String(raw.id),
          userId:    String(raw.user_id),
          title:     raw.title || '',
          message:   raw.message || '',
          type:      raw.type || 'SYSTEM',
          isRead:    raw.is_read === true,
          link:      raw.link || undefined,
          createdAt: raw.created_at || new Date().toISOString()
        };

        setNotifications(prev => [n, ...prev].slice(0, 20));
        if (!n.isRead) {
          setUnreadCount(c => c + 1);
        }
      })
      .on('postgres_changes', {
        event: 'UPDATE',
        schema: 'public',
        table: 'notifications',
        filter: `user_id=eq.${userId}`,
      }, (payload) => {
        const raw = payload.new as {
          id: string | number;
          user_id: string;
          title?: string;
          message?: string;
          type?: NotificationType;
          is_read?: boolean;
          link?: string;
          created_at?: string;
        };
        const n: Notification = {
          id:        String(raw.id),
          userId:    String(raw.user_id),
          title:     raw.title || '',
          message:   raw.message || '',
          type:      raw.type || 'SYSTEM',
          isRead:    raw.is_read === true,
          link:      raw.link || undefined,
          createdAt: raw.created_at || new Date().toISOString()
        };

        setNotifications(prev => prev.map(item => item.id === n.id ? n : item));
        fetchUnreadCountDirect();
      })
      .on('postgres_changes', {
        event: 'DELETE',
        schema: 'public',
        table: 'notifications',
        filter: `user_id=eq.${userId}`,
      }, (payload) => {
        const deletedId = String(payload.old.id);
        setNotifications(prev => prev.filter(item => item.id !== deletedId));
        fetchUnreadCountDirect();
      });

    channel.subscribe();

    return () => {
      supabase.removeChannel(channel);
    };
  }, [userId, fetchUnreadCountDirect]);

  const markAllRead = useCallback(async () => {
    if (!userId) return;
    try {
      await notificationService.markAllAsRead();
      setUnreadCount(0);
      setNotifications(prev => prev.map(n => ({ ...n, isRead: true })));
    } catch (err) {
      console.error('[useNotifications] markAllRead failed:', err);
    }
  }, [userId]);

  const markAsRead = useCallback(async (id: string) => {
    try {
      await notificationService.markAsRead(id);
      setNotifications(prev => prev.map(n => n.id === id ? { ...n, isRead: true } : n));
      setUnreadCount(prev => Math.max(0, prev - 1));
    } catch (err) {
      console.error('[useNotifications] markAsRead failed:', err);
    }
  }, []);

  return { 
    notifications, 
    unreadCount, 
    loading, 
    markAllRead, 
    markAsRead, 
    refresh: fetchNotifications 
  };
}
