'use server';

import { getCurrentUser } from '@/lib/auth';
import { revalidatePath } from 'next/cache';

function getApiUrl(): string {
  let url = process.env.API_URL || 
            process.env.NEXT_PUBLIC_API_URL || 
            (process.env.NODE_ENV === 'production' 
              ? 'https://gorentals-backend.onrender.com/api' 
              : 'http://localhost:8080/api');
  
  if (!url.endsWith('/api') && !url.endsWith('/api/')) {
    url = url.endsWith('/') ? `${url}api` : `${url}/api`;
  }

  if (process.env.NODE_ENV === 'production' && url.includes('localhost')) {
     throw new Error('FATAL: Production cannot route to localhost');
  }
  return url;
}

import { cookies } from 'next/headers';

// eslint-disable-next-line @typescript-eslint/no-explicit-any
function mapDisputeToSnakeCase(dispute: any) {
  if (!dispute) return null;
  return {
    id: dispute.id,
    booking_id: dispute.bookingId || dispute.booking_id,
    opened_by: dispute.openedBy || dispute.opened_by,
    opened_by_role: dispute.openedByRole || dispute.opened_by_role,
    reason_code: dispute.reasonCode || dispute.reason_code,
    description: dispute.description,
    status: dispute.status,
    evidence_urls: dispute.evidenceUrls || dispute.evidence_urls || [],
    owner_payout_amt: dispute.ownerPayoutAmt || dispute.owner_payout_amt || null,
    renter_refund_amt: dispute.renterRefundAmt || dispute.renter_refund_amt || null,
    resolved_by: dispute.resolvedBy || dispute.resolved_by || null,
    resolution_notes: dispute.resolutionNotes || dispute.resolution_notes || null,
    created_at: dispute.createdAt || dispute.created_at,
    updated_at: dispute.updatedAt || dispute.updated_at,
  };
}

export async function getEscrowSummary(bookingId: string) {
  const user = await getCurrentUser();
  if (!user) throw new Error('Unauthorized');

  const cookieStore = await cookies();
  const token = cookieStore.get('gorentals_token')?.value;
  if (!token) {
    throw new Error('No authentication token found');
  }

  const API_URL = getApiUrl();

  const res = await fetch(`${API_URL}/payments/escrow/${bookingId}`, {
    method: 'GET',
    headers: {
      'Content-Type': 'application/json',
      Authorization: `Bearer ${token}`,
    },
  });

  if (!res.ok) {
    const errText = await res.text();
    console.error('Spring Boot getEscrowSummary failed:', errText);
    throw new Error(`Failed to retrieve escrow summary: ${errText}`);
  }

  const data = await res.json();

  return {
    bookingId: data.bookingId,
    bookingStatus: data.bookingStatus || 'CONFIRMED',
    escrowStatus: data.escrowStatus,
    advanceAmount: Number(data.advanceAmount || 0),
    remainingAmount: Number(data.remainingAmount || 0),
    platformFee: Number(data.platformFee || 0),
    gstAmount: Number(data.gstAmount || 0),
    totalCollected: Number(data.totalCollected || 0),
    tdsAmount: Number(data.tdsAmount || 0),
    tcsAmount: Number(data.tcsAmount || 0),
    disputeWindowEndsAt: data.disputeWindowEndsAt,
  };
}

export async function openDisputeAction(data: {
  bookingId: string;
  openedByRole: 'RENTER' | 'OWNER';
  reasonCode: string;
  description: string;
  evidenceUrls?: string[];
}) {
  const user = await getCurrentUser();
  if (!user) throw new Error('Unauthorized');

  const cookieStore = await cookies();
  const token = cookieStore.get('gorentals_token')?.value;
  if (!token) {
    throw new Error('No authentication token found');
  }

  const API_URL = getApiUrl();

  const res = await fetch(`${API_URL}/disputes`, {
    method: 'POST',
    headers: {
      'Content-Type': 'application/json',
      Authorization: `Bearer ${token}`,
    },
    body: JSON.stringify({
      bookingId: data.bookingId,
      openedByRole: data.openedByRole,
      reasonCode: data.reasonCode,
      description: data.description,
      evidenceUrls: data.evidenceUrls || [],
    }),
  });

  if (!res.ok) {
    const errText = await res.text();
    console.error('Spring Boot openDispute failed:', errText);
    throw new Error(`Failed to open dispute: ${errText}`);
  }

  const dispute = await res.json();

  revalidatePath(`/my-bookings`);
  revalidatePath(`/owner/bookings`);
  revalidatePath(`/checkout/${data.bookingId}`);

  return mapDisputeToSnakeCase(dispute);
}

export async function getDisputesAction(bookingId: string) {
  const user = await getCurrentUser();
  if (!user) throw new Error('Unauthorized');

  const cookieStore = await cookies();
  const token = cookieStore.get('gorentals_token')?.value;
  if (!token) {
    throw new Error('No authentication token found');
  }

  const API_URL = getApiUrl();

  const res = await fetch(`${API_URL}/disputes/booking/${bookingId}`, {
    method: 'GET',
    headers: {
      'Content-Type': 'application/json',
      Authorization: `Bearer ${token}`,
    },
  });

  if (!res.ok) {
    const errText = await res.text();
    console.error('Spring Boot getDisputes failed:', errText);
    throw new Error(`Failed to fetch disputes: ${errText}`);
  }

  const disputes = await res.json();
  return (disputes || []).map(mapDisputeToSnakeCase);
}


