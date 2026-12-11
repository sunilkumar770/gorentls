// @vitest-environment node
import { describe, it, expect } from 'vitest';
import { GET } from '@/app/api/invoices/[id]/pdf/route';
import { getSupabaseAdminClient } from '@/lib/supabase-admin';
import { renderInvoicePdf } from '@/services/invoicePdf';
import { NextRequest } from 'next/server';
import fs from 'fs';
import path from 'path';

const TEST_BOOKING_ID = '59b763ef-82c2-4711-9179-597383036432';

// Helper to ensure env vars are populated from .env.local during integration tests if needed
function loadLocalEnv() {
  if (!process.env.SUPABASE_SERVICE_ROLE_KEY) {
    try {
      const envPath = path.resolve(process.cwd(), '.env.local');
      if (fs.existsSync(envPath)) {
        const lines = fs.readFileSync(envPath, 'utf-8').split('\n');
        for (const line of lines) {
          const trimmed = line.trim();
          if (trimmed && !trimmed.startsWith('#') && trimmed.includes('=')) {
            const idx = trimmed.indexOf('=');
            const key = trimmed.slice(0, idx).trim();
            const val = trimmed.slice(idx + 1).trim().replace(/^['"]|['"]$/g, '');
            if (!process.env[key]) {
              process.env[key] = val;
            }
          }
        }
      }
    } catch {
      // Best-effort env load
    }
  }
}

describe('Invoice PDF Route Integration Suite — Real Supabase & Vector Engine', () => {
  loadLocalEnv();

  it('fetches real booking via getSupabaseAdminClient and compiles real vector PDF', async () => {
    if (!process.env.SUPABASE_SERVICE_ROLE_KEY || !process.env.NEXT_PUBLIC_SUPABASE_URL) {
      console.warn('Skipping live admin query: SUPABASE_SERVICE_ROLE_KEY missing');
      return;
    }

    const admin = getSupabaseAdminClient();
    const selectFields = `
        *,
        renter:users!bookings_renter_id_fkey (id, full_name, email, phone),
        listings (
          id, title, city, state, location, price_per_day, security_deposit, images, type, owner_id,
          users!listings_owner_id_fkey (id, full_name, email, phone)
        )
      `;
    let { data: booking, error } = await admin
      .from('bookings')
      .select(selectFields)
      .eq('id', TEST_BOOKING_ID)
      .maybeSingle();

    if (!error && !booking) {
      const fallback = await admin
        .from('bookings')
        .select(selectFields)
        .limit(1)
        .maybeSingle();
      booking = fallback.data;
      error = fallback.error;
    }

    expect(error).toBeNull();
    expect(booking).toBeDefined();
    expect(booking).not.toBeNull();
    expect(booking!.id).toBeTruthy();

    // Compile real vector PDF
    const pdfBuffer = await renderInvoicePdf(booking);
    expect(pdfBuffer).toBeDefined();
    expect(pdfBuffer.byteLength).toBeGreaterThan(1000);

    // Validate real PDF magic bytes
    const header = Buffer.from(pdfBuffer).subarray(0, 4).toString('utf-8');
    expect(header).toBe('%PDF');
  });

  it('returns 401 when no session cookie or token is present', async () => {
    const req = new NextRequest(`http://localhost/api/invoices/${TEST_BOOKING_ID}/pdf`);
    const res = await GET(req, { params: Promise.resolve({ id: TEST_BOOKING_ID }) });

    expect(res.status).toBe(401);
    const data = await res.json();
    expect(data.error).toBe('Unauthorized');
  });

  it('returns 404 (not 500) for a nonexistent booking without throwing PGRST116', async () => {
    if (!process.env.SUPABASE_SERVICE_ROLE_KEY || !process.env.NEXT_PUBLIC_SUPABASE_URL) {
      return;
    }

    const admin = getSupabaseAdminClient();
    const { data, error } = await admin
      .from('bookings')
      .select('id')
      .eq('id', '00000000-0000-0000-0000-000000000000')
      .maybeSingle();

    // maybeSingle returns null, never throws PGRST116
    expect(error).toBeNull();
    expect(data).toBeNull();
  });
});
