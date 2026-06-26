'use server';

import { revalidatePath } from 'next/cache';
import { cookies } from 'next/headers';

const apiBaseUrl = process.env.NEXT_PUBLIC_API_URL || 'http://127.0.0.1:8080/api';

async function getAuthToken() {
  const cookieStore = await cookies();
  return cookieStore.get('gorentals_token')?.value;
}

export async function blockDatesAction(
  listingId: string,
  startDate: string,
  endDate: string
) {
  try {
    const token = await getAuthToken();
    if (!token) return { error: 'UNAUTHORIZED' };

    const response = await fetch(`${apiBaseUrl}/listings/${listingId}/block-dates`, {
      method: 'POST',
      headers: {
        'Content-Type': 'application/json',
        'Authorization': `Bearer ${token}`
      },
      body: JSON.stringify({ startDate, endDate })
    });

    if (!response.ok) {
      const errText = await response.text();
      return { error: errText || 'Failed to block dates' };
    }

    revalidatePath(`/listings/${listingId}`);
    return { success: true };
  } catch (err) {
    return { error: err instanceof Error ? err.message : 'Failed to block dates' };
  }
}

export async function unblockDatesAction(listingId: string, blockId: string) {
  try {
    const token = await getAuthToken();
    if (!token) return { error: 'UNAUTHORIZED' };

    const response = await fetch(`${apiBaseUrl}/listings/${listingId}/block-dates/${blockId}`, {
      method: 'DELETE',
      headers: {
        'Authorization': `Bearer ${token}`
      }
    });

    if (!response.ok) {
      const errText = await response.text();
      return { error: errText || 'Failed to unblock dates' };
    }

    revalidatePath(`/listings/${listingId}`);
    return { success: true };
  } catch (err) {
    return { error: err instanceof Error ? err.message : 'Failed to unblock dates' };
  }
}
