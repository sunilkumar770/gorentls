'use server';

import { revalidatePath } from 'next/cache';
import { cookies } from 'next/headers';

const apiBaseUrl = process.env.NEXT_PUBLIC_API_URL || 'http://127.0.0.1:8080/api';

async function getAuthToken() {
  const cookieStore = await cookies();
  return cookieStore.get('gorentals_token')?.value;
}

export async function createBookingAction(request: {
  listingId: string;
  startDate: string;
  endDate: string;
  quoteId: string;
  idempotencyKey?: string;
}) {
  try {
    const token = await getAuthToken();
    if (!token) return { error: 'UNAUTHORIZED' };

    const response = await fetch(`${apiBaseUrl}/bookings`, {
      method: 'POST',
      headers: {
        'Content-Type': 'application/json',
        'Authorization': `Bearer ${token}`
      },
      body: JSON.stringify(request)
    });

    if (!response.ok) {
      const errText = await response.text();
      try {
        const errJson = JSON.parse(errText);
        return { error: errJson.message || errJson.error || 'Failed to create booking' };
      } catch {
        return { error: errText || 'Failed to create booking' };
      }
    }

    const data = await response.json();
    revalidatePath('/my-rentals');
    return { success: true, data };
  } catch (err) {
    return { error: err instanceof Error ? err.message : 'Failed to create booking' };
  }
}

export async function acceptBookingAction(bookingId: string) {
  try {
    const token = await getAuthToken();
    if (!token) return { error: 'UNAUTHORIZED' };

    const response = await fetch(`${apiBaseUrl}/bookings/${bookingId}/confirm`, {
      method: 'POST',
      headers: {
        'Content-Type': 'application/json',
        'Authorization': `Bearer ${token}`
      }
    });

    if (!response.ok) {
      const errText = await response.text();
      return { error: errText || 'Failed to accept booking' };
    }

    const data = await response.json();
    revalidatePath('/my-rentals');
    revalidatePath(`/checkout/${bookingId}`);
    return { success: true, data };
  } catch (err) {
    return { error: err instanceof Error ? err.message : 'Failed to accept booking' };
  }
}

export async function rejectBookingAction(bookingId: string) {
  try {
    const token = await getAuthToken();
    if (!token) return { error: 'UNAUTHORIZED' };

    const response = await fetch(`${apiBaseUrl}/bookings/${bookingId}/reject`, {
      method: 'POST',
      headers: {
        'Content-Type': 'application/json',
        'Authorization': `Bearer ${token}`
      }
    });

    if (!response.ok) {
      const errText = await response.text();
      return { error: errText || 'Failed to reject booking' };
    }

    const data = await response.json();
    revalidatePath('/my-rentals');
    revalidatePath(`/checkout/${bookingId}`);
    return { success: true, data };
  } catch (err) {
    return { error: err instanceof Error ? err.message : 'Failed to reject booking' };
  }
}

export async function completeBookingAction(bookingId: string) {
  try {
    const token = await getAuthToken();
    if (!token) return { error: 'UNAUTHORIZED' };

    const response = await fetch(`${apiBaseUrl}/bookings/${bookingId}/complete`, {
      method: 'PATCH',
      headers: {
        'Content-Type': 'application/json',
        'Authorization': `Bearer ${token}`
      }
    });

    if (!response.ok) {
      const errText = await response.text();
      return { error: errText || 'Failed to complete booking' };
    }

    const data = await response.json();
    revalidatePath('/my-rentals');
    revalidatePath(`/checkout/${bookingId}`);
    return { success: true, data };
  } catch (err) {
    return { error: err instanceof Error ? err.message : 'Failed to complete booking' };
  }
}

export async function cancelBookingAction(bookingId: string) {
  try {
    const token = await getAuthToken();
    if (!token) return { error: 'UNAUTHORIZED' };

    const response = await fetch(`${apiBaseUrl}/bookings/${bookingId}/cancel`, {
      method: 'PATCH',
      headers: {
        'Content-Type': 'application/json',
        'Authorization': `Bearer ${token}`
      }
    });

    if (!response.ok) {
      const errText = await response.text();
      return { error: errText || 'Failed to cancel booking' };
    }

    const data = await response.json();
    revalidatePath('/my-rentals');
    revalidatePath(`/checkout/${bookingId}`);
    return { success: true, data };
  } catch (err) {
    return { error: err instanceof Error ? err.message : 'Failed to cancel booking' };
  }
}
