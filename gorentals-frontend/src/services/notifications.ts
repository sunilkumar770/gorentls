import api from '@/lib/axios';
import type { NotificationPage } from '@/types';

export async function getNotifications(
  page = 0,
  size = 20,
): Promise<NotificationPage> {
  const { data } = await api.get('/notifications', {
    params: { page, size }
  });

  // Spring Boot Page object has 'content', 'totalElements', etc.
  // The unreadCount might need a separate call or be part of the response if we customize it.
  // For now, let's keep it consistent with what the backend returns.

  const unreadCount = await getUnreadCount();

  return {
    content: data.content.map((n: any) => ({
      ...n,
      isRead: n.read || n.isRead, // Handle potential field name differences
      createdAt: n.createdAt,
    })),
    totalPages: data.totalPages,
    totalElements: data.totalElements,
    number: data.number,
    unreadCount: unreadCount,
  };
}

export async function markAsRead(notificationId: string): Promise<void> {
  await api.patch(`/notifications/${notificationId}/read`);
}

export async function markAllAsRead(): Promise<void> {
  await api.patch('/notifications/read-all');
}

export async function deleteNotification(notificationId: string): Promise<void> {
  await api.delete(`/notifications/${notificationId}`);
}

export async function getUnreadCount(): Promise<number> {
  try {
    const { data } = await api.get('/notifications/unread-count');
    return data.unreadCount || 0;
  } catch (error) {
    console.error('[notifications] getUnreadCount failed:', error);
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
