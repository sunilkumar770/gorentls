import { NextRequest, NextResponse } from 'next/server';
import { createServerClient } from '@supabase/ssr';
import { createClient } from '@supabase/supabase-js';
import { getSupabaseAdminClient } from '@/lib/supabase-admin';
import { renderInvoicePdf } from '@/services/invoicePdf';

export const dynamic = 'force-dynamic';

export async function GET(
  request: NextRequest,
  { params }: { params: Promise<{ id: string }> }
) {
  try {
    const resolvedParams = await params;
    const bookingId = resolvedParams?.id;

    if (!bookingId) {
      return NextResponse.json({ error: 'Booking ID is required' }, { status: 400 });
    }

    // 1. Authenticate the caller using cookies from request or Authorization header
    const supabaseUrl = process.env.NEXT_PUBLIC_SUPABASE_URL || 'https://placeholder.supabase.co';
    const supabaseAnonKey = process.env.NEXT_PUBLIC_SUPABASE_ANON_KEY || 'placeholder';

    let user: any = null;

    // Check Authorization header bearer token or fallback auth cookie
    const authHeader = request.headers.get('authorization');
    const bearerToken = authHeader?.startsWith('Bearer ') ? authHeader.substring(7) : undefined;
    const cookieToken =
      typeof request.cookies?.get === 'function'
        ? request.cookies.get('gorentals_token')?.value || request.cookies.get('token')?.value
        : undefined;
    const token = bearerToken || cookieToken;

    if (token) {
      try {
        const { verifyAndParseToken, isTokenExpired } = await import('@/utils/jwt');
        const payload = await verifyAndParseToken(token);
        if (payload && !isTokenExpired(payload) && payload.sub) {
          user = {
            id: payload.sub,
            email: payload.email,
          };
        }
      } catch {}

      if (!user && bearerToken) {
        try {
          const tokenClient = createClient(supabaseUrl, supabaseAnonKey);
          const { data, error } = await tokenClient.auth.getUser(bearerToken);
          if (!error && data?.user) {
            user = data.user;
          }
        } catch {}
      }
    }

    // Fall back to request cookies
    if (!user) {
      try {
        const authClient = createServerClient(supabaseUrl, supabaseAnonKey, {
          cookies: {
            getAll() {
              return typeof request.cookies?.getAll === 'function' ? request.cookies.getAll() : [];
            },
            setAll() {},
          },
        });
        const { data, error } = await authClient.auth.getUser();
        if (!error && data?.user) {
          user = data.user;
        }
      } catch {}
    }

    if (!user) {
      return NextResponse.json({ error: 'Unauthorized' }, { status: 401 });
    }

    // 2. Fetch booking using ADMIN client (bypasses RLS, avoids PGRST116)
    const admin = getSupabaseAdminClient();
    const { data: booking, error: fetchError } = await admin
      .from('bookings')
      .select(`
        *,
        renter:users!bookings_renter_id_fkey (id, full_name, email, phone),
        listings (
          id, title, city, state, location, price_per_day, security_deposit, images, type, owner_id,
          users!listings_owner_id_fkey (id, full_name, email, phone)
        )
      `)
      .eq('id', bookingId)
      .maybeSingle();

    if (fetchError) {
      console.error('[API /api/invoices/[id]/pdf] Supabase query error:', fetchError);
      return NextResponse.json({ error: 'Database error' }, { status: 500 });
    }

    if (!booking) {
      return NextResponse.json({ error: 'Booking not found' }, { status: 404 });
    }

    // 3. Authorization check — verify active status & DB role (renter, owner, or DB-confirmed admin only)
    const { data: dbUser, error: dbUserErr } = await admin
      .from('users')
      .select('user_type, is_active')
      .eq('id', user.id)
      .maybeSingle();

    if (dbUserErr || (dbUser && (dbUser.is_active === false || dbUser.is_active === null))) {
      return NextResponse.json({ error: 'Forbidden' }, { status: 403 });
    }

    const renterId = booking.renter_id || booking.renter?.id;
    const listingData = Array.isArray(booking.listings) ? booking.listings[0] : booking.listings;
    const ownerId = booking.owner_id || listingData?.owner_id || listingData?.users?.id;

    const isRenter = user.id === renterId;
    const isOwner = user.id === ownerId;

    const verifiedDbRole = String(dbUser?.user_type || '').replace(/^ROLE_/, '').toUpperCase();
    const isAdmin = verifiedDbRole === 'ADMIN' || verifiedDbRole === 'SUPER_ADMIN';

    if (!isRenter && !isOwner && !isAdmin) {
      return NextResponse.json({ error: 'Forbidden' }, { status: 403 });
    }

    // 4. Generate crisp, vector PDF using @react-pdf/renderer
    const pdfBuffer = await renderInvoicePdf(booking);

    return new NextResponse(new Uint8Array(pdfBuffer), {
      status: 200,
      headers: {
        'Content-Type': 'application/pdf',
        'Content-Disposition': `attachment; filename="GoRentls_Invoice_${bookingId}.pdf"`,
        'Content-Length': String(pdfBuffer.length),
        'Cache-Control': 'no-store, private',
      },
    });
  } catch (error: any) {
    console.error('[API /api/invoices/[id]/pdf] Error generating PDF:', error);
    return NextResponse.json(
      { error: 'Failed to generate invoice PDF' },
      { status: 500 }
    );
  }
}
