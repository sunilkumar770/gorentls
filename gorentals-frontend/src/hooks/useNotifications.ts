// src/hooks/useNotifications.ts
'use client';

import { useEffect, useState, useCallback, useRef, useContext } from 'react';
import { supabase } from '@/lib/supabase';
import { notificationService } from '@/services/notifications';
import { NotificationsContext } from '@/components/providers/NotificationsProvider';
import type { Notification } from '@/types';

export function useNotifications(userId: string | undefined) {
  const sharedCtx = useContext(NotificationsContext);
  const [notifications, setNotifications] = useState<Notification[]>([]);
  const [unreadCount, setUnreadCount] = useState(0);
  const [loading, setLoading] = useState(true);
  const [channelId] = useState(() => Math.random().toString(36).slice(2));
  const channelRef = useRef<any>(null);
  const abortControllerRef = useRef<AbortController | null>(null);

  // ── Query Supabase directly for unread count (Instant: ~10ms) ──
  const fetchUnreadCountDirect = useCallback(async () => {
    if (sharedCtx || !userId) return;
    abortControllerRef.current?.abort();
    const controller = new AbortController();
    abortControllerRef.current = controller;

    try {
      const query: any = supabase
        .from('notifications')
        .select('*', { count: 'exact', head: true })
        .eq('user_id', userId)
        .eq('is_read', false);

      const { count, error } =
        typeof query.abortSignal === 'function'
          ? await query.abortSignal(controller.signal)
          : await query;

      if (controller.signal.aborted) return;
      if (error) throw error;
      setUnreadCount(count || 0);
    } catch (err: any) {
      if (err?.name === 'AbortError' || controller.signal.aborted) return;
      console.warn('[useNotifications] Supabase unread count query failed:', err);
    }
  }, [sharedCtx, userId]);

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

  // ── Mount Effect: Fetch ONLY the unread count via Supabase ──
  useEffect(() => {
    if (sharedCtx) return;
    if (!userId) {
      setNotifications([]);
      setUnreadCount(0);
      setLoading(false);
      return;
    }

    fetchUnreadCountDirect().finally(() => {
      setLoading(false);
    });

    const handleReadEvent = () => {
      fetchUnreadCountDirect();
    };

    window.addEventListener('notifications_read', handleReadEvent);
    return () => {
      window.removeEventListener('notifications_read', handleReadEvent);
      abortControllerRef.current?.abort();
    };
  }, [sharedCtx, userId, fetchUnreadCountDirect]);

  // ── Real-time Supabase Postgres Changes Channel (Live Badge & Feed Updates) ──
  useEffect(() => {
    if (sharedCtx || !userId) return;

    // Use a unique channel name per hook instance to prevent simultaneous mount collisions (e.g. MobileTopBar and BottomNav)
    const channelName = `notifications:${userId}:${channelId}`;
    const channel = supabase.channel(channelName);
    channelRef.current = channel;

    channel
      .on('postgres_changes', {
        event: 'INSERT',
        schema: 'public',
        table: 'notifications',
        filter: `user_id=eq.${userId}`,
      }, (payload) => {
        const raw = payload.new as any;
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
        const raw = payload.new as any;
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
      if (channelRef.current) {
        supabase.removeChannel(channelRef.current);
        channelRef.current = null;
      }
    };
  }, [userId, channelId, fetchUnreadCountDirect]);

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

  if (sharedCtx) {
    return sharedCtx;
  }

  return { 
    notifications, 
    unreadCount, 
    loading, 
    markAllRead, 
    markAsRead, 
    refresh: fetchNotifications 
  };
}
