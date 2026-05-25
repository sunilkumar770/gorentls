// src/hooks/useNotifications.ts
'use client';

import { useEffect, useState, useCallback } from 'react';
import { supabase } from '@/lib/supabase';
import { notificationService } from '@/services/notifications';
import type { Notification, NotificationType } from '@/types';

export function useNotifications(userId: string | undefined) {
  const [notifications, setNotifications] = useState<Notification[]>([]);
  const [unreadCount, setUnreadCount] = useState(0);
  const [loading, setLoading] = useState(true);

  // ── Optimized: Query Supabase directly for unread count (Fast path: ~10ms, no Render calls) ──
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
      console.warn('[useNotifications] Supabase unread count query fallback:', err);
      // Failover to notificationService if needed
      try {
        const count = await notificationService.getUnreadCount();
        setUnreadCount(count);
      } catch (innerErr) {
        console.error('[useNotifications] getUnreadCount failover failed:', innerErr);
      }
    }
  }, [userId]);

  // ── On-demand: Fetches notifications from Render (only called when user is on notifications page or logs in) ──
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

  // ── Mount Effect: Fetch ONLY the unread count via Supabase (Zero Render cold starts) ──
  useEffect(() => {
    if (!userId) {
      setNotifications([]);
      setUnreadCount(0);
      setLoading(false);
      return;
    }

    // Direct Supabase unread count check is instant and never hits Render
    fetchUnreadCountDirect().finally(() => {
      setLoading(false);
    });
  }, [userId, fetchUnreadCountDirect]);

  // ── Polling Effect: Fetch unread count from Spring Boot backend API every 30 seconds when logged in ──
  useEffect(() => {
    if (!userId) return;

    const poll = async () => {
      try {
        const count = await notificationService.getUnreadCount();
        setUnreadCount(count);
      } catch (err) {
        console.warn('[useNotifications] Polling backend unread count failed:', err);
      }
    };

    const interval = setInterval(poll, 30000);
    return () => clearInterval(interval);
  }, [userId]);

  // ── Real-time Supabase Postgres Changes Channel (Live Badge Updates) ──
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
        // Increment badge directly on realtime payload insert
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

        // Update local list if updated
        setNotifications(prev => prev.map(item => item.id === n.id ? n : item));
        // Dynamically recalculate unread counts on updates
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
