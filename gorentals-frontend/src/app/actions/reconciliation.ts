'use server';

import { revalidatePath } from 'next/cache';
import { cookies } from 'next/headers';

const apiBaseUrl = process.env.NEXT_PUBLIC_API_URL || 'http://127.0.0.1:8080/api';

async function getAuthToken() {
  const cookieStore = await cookies();
  return cookieStore.get('gorentals_token')?.value;
}

export async function triggerReconciliationAction() {
  try {
    const token = await getAuthToken();
    if (!token) return { error: 'UNAUTHORIZED' };

    const response = await fetch(`${apiBaseUrl}/admin/reconciliation/trigger`, {
      method: 'POST',
      headers: {
        'Content-Type': 'application/json',
        'Authorization': `Bearer ${token}`
      }
    });

    if (!response.ok) {
      const errText = await response.text();
      return { error: errText || 'Failed to trigger reconciliation run' };
    }

    const data = await response.json();
    revalidatePath('/admin');
    return { success: true, data };
  } catch (err) {
    return { error: err instanceof Error ? err.message : 'Failed to trigger reconciliation run' };
  }
}

export async function getReconciliationRunsAction() {
  try {
    const token = await getAuthToken();
    if (!token) return [];

    const response = await fetch(`${apiBaseUrl}/admin/reconciliation/runs`, {
      method: 'GET',
      headers: {
        'Content-Type': 'application/json',
        'Authorization': `Bearer ${token}`
      }
    });

    if (!response.ok) {
      return [];
    }

    return await response.json();
  } catch (err) {
    console.error('getReconciliationRunsAction failed:', err);
    return [];
  }
}

export async function getReconciliationResultsAction(runId?: string) {
  try {
    const token = await getAuthToken();
    if (!token) return [];

    const url = runId 
      ? `${apiBaseUrl}/admin/reconciliation/results?runId=${runId}`
      : `${apiBaseUrl}/admin/reconciliation/results`;

    const response = await fetch(url, {
      method: 'GET',
      headers: {
        'Content-Type': 'application/json',
        'Authorization': `Bearer ${token}`
      }
    });

    if (!response.ok) {
      return [];
    }

    return await response.json();
  } catch (err) {
    console.error('getReconciliationResultsAction failed:', err);
    return [];
  }
}

export async function resolveReconciliationResultAction(resultId: string, notes: string) {
  try {
    const token = await getAuthToken();
    if (!token) return { error: 'UNAUTHORIZED' };

    const response = await fetch(`${apiBaseUrl}/admin/reconciliation/results/${resultId}/resolve`, {
      method: 'PATCH',
      headers: {
        'Content-Type': 'application/json',
        'Authorization': `Bearer ${token}`,
      },
      body: JSON.stringify({ notes })
    });

    if (!response.ok) {
      const errText = await response.text();
      return { error: errText || 'Failed to resolve reconciliation result' };
    }

    const data = await response.json();
    revalidatePath('/admin');
    return { success: true, data };
  } catch (err) {
    return { error: err instanceof Error ? err.message : 'Failed to resolve reconciliation result' };
  }
}
