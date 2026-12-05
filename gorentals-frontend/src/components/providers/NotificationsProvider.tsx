// src/components/providers/NotificationsProvider.tsx
'use client';

import React, { createContext, useContext, useEffect, useState, useCallback, useRef } from 'react';
import { supabase } from '@/lib/supabase';
import { notificationService } from '@/services/notifications';
import { useAuth } from '@/hooks/useAuth';
import type { Notification } from '@/types';

export interface NotificationsContextValue {
  notifications: Notification[];
  unreadCount: number;
  loading: boolean;
  markAllRead: () => Promise<void>;
  markAsRead: (id: string) => Promise<void>;
  refresh: () => Promise<void>;
}

export const NotificationsContext = createContext<NotificationsContextValue | null>(null);

export function NotificationsProvider({
  userId: userIdProp,
  children,
}: {
  userId?: string;
  children: React.ReactNode;
}) {
  const { user } = useAuth();
  const userId = userIdProp || user?.id;
  const [notifications, setNotifications] = useState<Notification[]>([]);
  const [unreadCount, setUnreadCount] = useState(0);
  const [loading, setLoading] = useState(true);
  const channelRef = useRef<any>(null);
  const inFlightCountRef = useRef<Promise<void> | null>(null);
  const abortControllerRef = useRef<AbortController | null>(null);
  const fetchedForUserRef = useRef<string | null>(null);

  const fetchUnreadCountDirect = useCallback(async () => {
    if (!userId) return;
    if (inFlightCountRef.current) {
      return inFlightCountRef.current;
    }

    const controller = new AbortController();
    abortControllerRef.current = controller;

    let promise: Promise<void>;
    promise = (async () => {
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
        console.warn('[NotificationsProvider] Supabase unread count query failed:', err);
      } finally {
        inFlightCountRef.current = null;
      }
    })();

    inFlightCountRef.current = promise;
    return promise;
  }, [userId]);

  const fetchNotifications = useCallback(async () => {
    if (!userId) return;
    try {
      setLoading(true);
      const data = await notificationService.getNotifications(0, 20);
      setNotifications(data.content);
      setUnreadCount(data.unreadCount);
    } catch (err) {
      console.error('[NotificationsProvider] fetchNotifications failure:', err);
    } finally {
      setLoading(false);
    }
  }, [userId]);

  useEffect(() => {
    if (!userId) {
      fetchedForUserRef.current = null;
      setNotifications([]);
      setUnreadCount(0);
      setLoading(false);
      return;
    }

    if (fetchedForUserRef.current !== userId) {
      fetchedForUserRef.current = userId;
      fetchUnreadCountDirect().finally(() => {
        setLoading(false);
      });
    } else {
      setLoading(false);
    }

    const handleReadEvent = () => {
      fetchUnreadCountDirect();
    };

    window.addEventListener('notifications_read', handleReadEvent);
    window.addEventListener('notifications:read', handleReadEvent);
    return () => {
      window.removeEventListener('notifications_read', handleReadEvent);
      window.removeEventListener('notifications:read', handleReadEvent);
      abortControllerRef.current?.abort();
      inFlightCountRef.current = null;
    };
  }, [userId, fetchUnreadCountDirect]);

  useEffect(() => {
    if (!userId) return;

    const channelName = `notifications:${userId}:provider`;
    const channel = supabase.channel(channelName);
    channelRef.current = channel;

    channel
      .on(
        'postgres_changes',
        {
          event: 'INSERT',
          schema: 'public',
          table: 'notifications',
          filter: `user_id=eq.${userId}`,
        },
        (payload) => {
          const raw = payload.new as any;
          const n: Notification = {
            id: String(raw.id),
            userId: String(raw.user_id),
            title: raw.title || '',
            message: raw.message || '',
            type: raw.type || 'SYSTEM',
            isRead: raw.is_read === true,
            link: raw.link || undefined,
            createdAt: raw.created_at || new Date().toISOString(),
          };

          setNotifications((prev) => [n, ...prev].slice(0, 20));
          if (!n.isRead) {
            setUnreadCount((c) => c + 1);
          }
        }
      )
      .on(
        'postgres_changes',
        {
          event: 'UPDATE',
          schema: 'public',
          table: 'notifications',
          filter: `user_id=eq.${userId}`,
        },
        (payload) => {
          const raw = payload.new as any;
          const n: Notification = {
            id: String(raw.id),
            userId: String(raw.user_id),
            title: raw.title || '',
            message: raw.message || '',
            type: raw.type || 'SYSTEM',
            isRead: raw.is_read === true,
            link: raw.link || undefined,
            createdAt: raw.created_at || new Date().toISOString(),
          };

          setNotifications((prev) => prev.map((item) => (item.id === n.id ? n : item)));
          fetchUnreadCountDirect();
        }
      )
      .on(
        'postgres_changes',
        {
          event: 'DELETE',
          schema: 'public',
          table: 'notifications',
          filter: `user_id=eq.${userId}`,
        },
        (payload) => {
          const deletedId = String(payload.old.id);
          setNotifications((prev) => prev.filter((item) => item.id !== deletedId));
          fetchUnreadCountDirect();
        }
      );

    channel.subscribe();

    return () => {
      if (channelRef.current) {
        supabase.removeChannel(channelRef.current);
        channelRef.current = null;
      }
    };
  }, [userId, fetchUnreadCountDirect]);

  const markAllRead = useCallback(async () => {
    if (!userId) return;
    try {
      await notificationService.markAllAsRead();
      setUnreadCount(0);
      setNotifications((prev) => prev.map((n) => ({ ...n, isRead: true })));
    } catch (err) {
      console.error('[NotificationsProvider] markAllRead failed:', err);
    }
  }, [userId]);

  const markAsRead = useCallback(async (id: string) => {
    try {
      await notificationService.markAsRead(id);
      setNotifications((prev) => prev.map((n) => (n.id === id ? { ...n, isRead: true } : n)));
      setUnreadCount((prev) => Math.max(0, prev - 1));
    } catch (err) {
      console.error('[NotificationsProvider] markAsRead failed:', err);
    }
  }, []);

  return (
    <NotificationsContext.Provider
      value={{
        notifications,
        unreadCount,
        loading,
        markAllRead,
        markAsRead,
        refresh: fetchNotifications,
      }}
    >
      {children}
    </NotificationsContext.Provider>
  );
}

export function useNotificationsContext() {
  return useContext(NotificationsContext);
}
