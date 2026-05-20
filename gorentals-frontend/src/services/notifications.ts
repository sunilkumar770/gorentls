import { supabase } from '@/lib/supabase';
import type { NotificationPage } from '@/types';

export async function getNotifications(
  page = 0,
  size = 20,
): Promise<NotificationPage> {
  const { data: { user } } = await supabase.auth.getUser();
  if (!user) return { content: [], totalPages: 0, totalElements: 0, number: page, unreadCount: 0 };

  const from = page * size;
  const to = from + size - 1;

  const { data, count, error } = await supabase
    .from('notifications')
    .select('*', { count: 'exact' })
    .eq('user_id', user.id)
    .order('created_at', { ascending: false })
    .range(from, to);

  if (error) throw error;

  const { count: unreadCount } = await supabase
    .from('notifications')
    .select('*', { count: 'exact', head: true })
    .eq('user_id', user.id)
    .eq('is_read', false);

  const items = (data || []).map((n: any) => ({
    ...n,
    isRead: n.is_read,
    createdAt: n.created_at,
  }));

  return {
    content: items,
    totalPages: Math.ceil((count || 0) / size),
    totalElements: count || 0,
    number: page,
    unreadCount: unreadCount || 0,
  };
}

export async function markAsRead(notificationId: string): Promise<void> {
  const { error } = await supabase
    .from('notifications')
    .update({ is_read: true })
    .eq('id', notificationId);
  if (error) throw error;
}

export async function markAllAsRead(): Promise<void> {
  const { data: { user } } = await supabase.auth.getUser();
  if (!user) return;
  const { error } = await supabase
    .from('notifications')
    .update({ is_read: true })
    .eq('user_id', user.id)
    .eq('is_read', false);
  if (error) throw error;
}

export async function deleteNotification(notificationId: string): Promise<void> {
  const { error } = await supabase
    .from('notifications')
    .delete()
    .eq('id', notificationId);
  if (error) throw error;
}

export async function getUnreadCount(): Promise<number> {
  const { data: { user } } = await supabase.auth.getUser();
  if (!user) return 0;
  const { count, error } = await supabase
    .from('notifications')
    .select('*', { count: 'exact', head: true })
    .eq('user_id', user.id)
    .eq('is_read', false);
  if (error) return 0;
  return count || 0;
}

export const notificationService = {
  getNotifications,
  markAsRead,
  markAllAsRead,
  getUnreadCount,
  deleteNotification,
};
