import { NextRequest, NextResponse } from 'next/server';
import { getSupabaseAdminClient } from '@/lib/supabase';
import { requireSession } from '@/lib/auth/requireSession';
import { checkListingHasFutureBookings } from '@/lib/listingBookings';

export const dynamic = 'force-dynamic';

const PUBLIC_LISTING_COLUMNS =
  'id, owner_id, title, description, category, type, vehicle_subtype, seating_capacity, has_ac, driver_option, daily_km_limit, extra_km_rate, fuel_type, transmission, permit_type, price_per_day, security_deposit, self_drive_rate_paise, with_driver_rate_paise, deposit_paise, advance_pct, min_rental_days, offers_self_drive, offers_with_driver, self_drive_price_per_day, with_driver_price_per_day, driver_notes, images, city, state, location, map_url, latitude, longitude, formatted_address, place_id, locality, postal_code, landmark, address_source, is_address_verified, address_verified_at, is_published, is_available, is_bookable, status, verification_status, owner_kyc_eligible, specifications, total_ratings, rating_count, created_at, updated_at';

const ALLOWED_PATCH_FIELDS = new Set([
  'title',
  'description',
  'price_per_day',
  'security_deposit',
  'images',
  'city',
  'location',
  'specifications',
]);

export async function GET(
  req: NextRequest,
  { params }: { params: Promise<{ id: string }> }
) {
  try {
    const { id } = await params;
    if (!id) {
      return NextResponse.json({ error: 'Bad Request', message: 'Missing listing ID' }, { status: 400 });
    }

    const supabase = getSupabaseAdminClient();
    const { data: listing, error } = await supabase
      .from('listings')
      .select(PUBLIC_LISTING_COLUMNS)
      .eq('id', id)
      .neq('status', 'deleted')
      .maybeSingle();

    if (error) {
      console.error('[GET /api/listings/[id]] Database query error:', error);
      return NextResponse.json({ error: 'Database Error', message: 'Failed to fetch listing' }, { status: 500 });
    }

    if (!listing) {
      return NextResponse.json({ error: 'Not Found', message: 'Listing not found' }, { status: 404 });
    }

    const isPubliclyVisible =
      listing.status === 'active' &&
      listing.is_published === true &&
      listing.is_available === true &&
      listing.is_bookable === true &&
      listing.verification_status === 'VERIFIED' &&
      listing.owner_kyc_eligible === true;

    if (!isPubliclyVisible) {
      const { session } = await requireSession(req);
      const isOwner = Boolean(session && listing.owner_id === session.userId);
      const isAdmin = Boolean(session && (session.role === 'ADMIN' || session.role === 'SUPER_ADMIN'));
      if (!isOwner && !isAdmin) {
        return NextResponse.json({ error: 'Not Found', message: 'Listing not found' }, { status: 404 });
      }
    }

    const { owner_kyc_eligible: _omit, ...publicListing } = listing;
    return NextResponse.json({ success: true, listing: publicListing });
  } catch (err: any) {
    console.error('[GET /api/listings/[id]] Unexpected error:', err);
    return NextResponse.json({ error: 'Internal Server Error', message: 'Internal server error' }, { status: 500 });
  }
}

export async function PATCH(
  req: Request,
  { params }: { params: Promise<{ id: string }> }
) {
  try {
    const { id } = await params;
    if (!id) {
      return NextResponse.json({ error: 'Bad Request', message: 'Missing listing ID' }, { status: 400 });
    }

    const { session, errorResponse } = await requireSession(req);
    if (errorResponse || !session) {
      return errorResponse || NextResponse.json({ error: 'Unauthorized', message: 'Authentication required' }, { status: 401 });
    }

    const supabase = getSupabaseAdminClient();

    // Fetch existing listing
    const { data: existing, error: fetchErr } = await supabase
      .from('listings')
      .select('id, owner_id, status, specifications')
      .eq('id', id)
      .neq('status', 'deleted')
      .maybeSingle();

    if (fetchErr) {
      console.error('[PATCH /api/listings/[id]] Fetch failed:', fetchErr);
      return NextResponse.json({ error: 'Database Error', message: 'Failed to load listing' }, { status: 500 });
    }

    if (!existing) {
      return NextResponse.json({ error: 'Not Found', message: 'Listing not found' }, { status: 404 });
    }

    const isOwner = existing.owner_id === session.userId;
    const isAdmin = session.role === 'ADMIN' || session.role === 'SUPER_ADMIN';

    if (!isOwner && !isAdmin) {
      return NextResponse.json({ error: 'Forbidden', message: 'You do not have permission to edit this listing' }, { status: 403 });
    }

    let body: any;
    try {
      body = await req.json();
    } catch {
      return NextResponse.json({ error: 'Bad Request', message: 'Invalid JSON request payload' }, { status: 400 });
    }

    if (!body || typeof body !== 'object' || Array.isArray(body)) {
      return NextResponse.json({ error: 'Bad Request', message: 'Invalid request body' }, { status: 400 });
    }

    const unknownFields = Object.keys(body).filter((k) => !ALLOWED_PATCH_FIELDS.has(k));
    if (unknownFields.length > 0) {
      return NextResponse.json(
        { error: 'Bad Request', message: `Unsupported or forbidden fields: ${unknownFields.join(', ')}` },
        { status: 400 }
      );
    }

    const updatePayload: Record<string, any> = {
      updated_at: new Date().toISOString(),
    };

    if (typeof body.title === 'string' && body.title.trim().length >= 3) {
      updatePayload.title = body.title.trim();
    }
    if (typeof body.description === 'string' && body.description.trim().length >= 20) {
      updatePayload.description = body.description.trim();
    }
    if (body.price_per_day !== undefined && !isNaN(Number(body.price_per_day)) && Number(body.price_per_day) > 0) {
      updatePayload.price_per_day = Number(body.price_per_day);
    }
    if (body.security_deposit !== undefined && !isNaN(Number(body.security_deposit)) && Number(body.security_deposit) >= 0) {
      updatePayload.security_deposit = Number(body.security_deposit);
    }
    if (Array.isArray(body.images)) {
      updatePayload.images = body.images.filter((img: any) => typeof img === 'string');
    }
    if (typeof body.city === 'string') {
      updatePayload.city = body.city.trim();
    }
    if (typeof body.location === 'string') {
      updatePayload.location = body.location.trim();
    }
    if (typeof body.specifications === 'object' && body.specifications !== null && !Array.isArray(body.specifications)) {
      updatePayload.specifications = {
        ...(existing.specifications || {}),
        ...body.specifications,
      };
    }

    const { data: updated, error: updateErr } = await supabase
      .from('listings')
      .update(updatePayload)
      .eq('id', id)
      .select(PUBLIC_LISTING_COLUMNS)
      .single();

    if (updateErr) {
      console.error('[PATCH /api/listings/[id]] Update failed:', updateErr);
      return NextResponse.json({ error: 'Database Error', message: 'Failed to update listing' }, { status: 500 });
    }

    const { owner_kyc_eligible: _omit, ...publicUpdated } = updated;
    return NextResponse.json({ success: true, listing: publicUpdated });
  } catch (err: any) {
    console.error('[PATCH /api/listings/[id]] Unexpected error:', err);
    return NextResponse.json({ error: 'Internal Server Error', message: 'Internal server error' }, { status: 500 });
  }
}

export async function DELETE(
  req: Request,
  { params }: { params: Promise<{ id: string }> }
) {
  try {
    const { id } = await params;
    if (!id) {
      return NextResponse.json({ error: 'Bad Request', message: 'Missing listing ID' }, { status: 400 });
    }

    const { session, errorResponse } = await requireSession(req);
    if (errorResponse || !session) {
      return errorResponse || NextResponse.json({ error: 'Unauthorized', message: 'Authentication required' }, { status: 401 });
    }

    const supabase = getSupabaseAdminClient();

    const { data: existing, error: fetchErr } = await supabase
      .from('listings')
      .select('id, owner_id, status')
      .eq('id', id)
      .maybeSingle();

    if (fetchErr) {
      console.error('[DELETE /api/listings/[id]] Fetch failed:', fetchErr);
      return NextResponse.json({ error: 'Database Error', message: 'Failed to load listing' }, { status: 500 });
    }

    if (!existing) {
      return NextResponse.json({ error: 'Not Found', message: 'Listing not found' }, { status: 404 });
    }

    const isOwner = existing.owner_id === session.userId;
    const isAdmin = session.role === 'ADMIN' || session.role === 'SUPER_ADMIN';

    if (!isOwner && !isAdmin) {
      return NextResponse.json({ error: 'Forbidden', message: 'You do not have permission to delete this listing' }, { status: 403 });
    }

    // Check future active bookings
    const hasBookings = await checkListingHasFutureBookings(id);
    if (hasBookings) {
      return NextResponse.json(
        {
          error: 'Conflict',
          message: 'Cannot delete listing with active or upcoming bookings. Archive or unpublish instead.',
        },
        { status: 409 }
      );
    }

    // Soft delete
    const now = new Date().toISOString();
    const { error: deleteErr } = await supabase
      .from('listings')
      .update({
        status: 'deleted',
        is_published: false,
        is_bookable: false,
        is_available: false,
        deleted_at: now,
        updated_at: now,
      })
      .eq('id', id);

    if (deleteErr) {
      console.error('[DELETE /api/listings/[id]] Delete failed:', deleteErr);
      return NextResponse.json({ error: 'Database Error', message: 'Failed to delete listing' }, { status: 500 });
    }

    return NextResponse.json({ success: true, message: 'Listing deleted successfully' });
  } catch (err: any) {
    console.error('[DELETE /api/listings/[id]] Unexpected error:', err);
    return NextResponse.json({ error: 'Internal Server Error', message: 'Internal server error' }, { status: 500 });
  }
}
