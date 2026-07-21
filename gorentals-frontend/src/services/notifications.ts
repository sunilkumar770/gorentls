// src/services/notifications.ts — COMPLETE SUPABASE-ONLY VERSION
// Production-ready, zero-downtime, TypeScript-strict
// Fully bypasses defunct Spring Boot backend

import { supabase } from '@/lib/supabase';
import type { NotificationPage, Notification, NotificationType } from '@/types';

export async function getNotifications(
  page = 0,
  size = 20,
): Promise<NotificationPage> {
  try {
    const { data: { user }, error: authError } = await supabase.auth.getUser();
    if (authError || !user) {
      throw new Error('User not authenticated');
    }

    const from = page * size;
    const to = from + size - 1;

    // Run paginated fetch + unread count in parallel — single auth call shared
    const [paginatedResult, unreadResult] = await Promise.all([
      supabase
        .from('notifications')
        .select('*', { count: 'exact' })
        .eq('user_id', user.id)
        .order('created_at', { ascending: false })
        .range(from, to),
      supabase
        .from('notifications')
        .select('*', { count: 'exact', head: true })
        .eq('user_id', user.id)
        .eq('is_read', false),
    ]);

    if (paginatedResult.error) throw paginatedResult.error;

    // Map database snake_case fields to frontend camelCase type contract
    const content: Notification[] = (paginatedResult.data || []).map((n: any) => ({
      id: String(n.id),
      userId: String(n.user_id),
      title: n.title || '',
      message: n.message || '',
      type: (n.type as NotificationType) || 'SYSTEM',
      isRead: n.is_read === true,
      link: n.link || undefined,
      createdAt: n.created_at || new Date().toISOString()
    }));

    const totalElements = paginatedResult.count || 0;
    const totalPages = Math.ceil(totalElements / size);

    return {
      content,
      totalPages,
      totalElements,
      number: page,
      unreadCount: unreadResult.count || 0,
    };
  } catch (error: any) {
    console.error('[notifications] getNotifications failed:', error.message || error);
    return {
      content: [],
      totalPages: 0,
      totalElements: 0,
      number: page,
      unreadCount: 0,
    };
  }
}

export async function markAsRead(notificationId: string): Promise<void> {
  try {
    const { error } = await supabase
      .from('notifications')
      .update({ is_read: true })
      .eq('id', notificationId);

    if (error) throw error;
  } catch (error: any) {
    console.error(`[notifications] markAsRead failed for ${notificationId}:`, error.message || error);
    throw new Error(`Failed to mark notification as read: ${error.message || 'database error'}`);
  }
}

export async function markAllAsRead(): Promise<void> {
  try {
    const { data: { user }, error: authError } = await supabase.auth.getUser();
    if (authError || !user) {
      throw new Error('User not authenticated');
    }

    const { error } = await supabase
      .from('notifications')
      .update({ is_read: true })
      .eq('user_id', user.id)
      .eq('is_read', false);

    if (error) throw error;
  } catch (error: any) {
    console.error('[notifications] markAllAsRead failed:', error.message || error);
    throw new Error(`Failed to mark all notifications as read: ${error.message || 'database error'}`);
  }
}

export async function deleteNotification(notificationId: string): Promise<void> {
  try {
    const { error } = await supabase
      .from('notifications')
      .delete()
      .eq('id', notificationId);

    if (error) throw error;
  } catch (error: any) {
    console.error(`[notifications] deleteNotification failed for ${notificationId}:`, error.message || error);
    throw new Error(`Failed to delete notification: ${error.message || 'database error'}`);
  }
}

export async function getUnreadCount(): Promise<number> {
  try {
    const { data: { user } } = await supabase.auth.getUser();
    if (!user) return 0;

    const { count, error } = await supabase
      .from('notifications')
      .select('*', { count: 'exact', head: true })
      .eq('user_id', user.id)
      .eq('is_read', false);

    if (error) throw error;
    return count || 0;
  } catch (error: any) {
    console.error('[notifications] getUnreadCount failed:', error.message || error);
    return 0;
  }
}

export const notificationService = {
  getNotifications,
  markAsRead,
  markAllAsRead,
  getUnreadCount,
  deleteNotification,
};
