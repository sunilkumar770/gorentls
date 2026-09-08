import { NextRequest, NextResponse } from 'next/server';
import { revalidatePath } from 'next/cache';
import { createClient } from '@supabase/supabase-js';
import { requireOwner } from '@/lib/requireOwner';
import { checkListingHasFutureBookings } from '@/lib/listingBookings';

export const dynamic = 'force-dynamic';

function getSupabaseAdmin() {
  return createClient(
    process.env.NEXT_PUBLIC_SUPABASE_URL!,
    process.env.SUPABASE_SERVICE_ROLE_KEY!
  );
}

export async function DELETE(
  req: NextRequest,
  context: { params: Promise<{ id: string }> | { id: string } }
) {
  try {
    const owner = await requireOwner(req);
    if (!owner) {
      return NextResponse.json(
        { success: false, message: 'Unauthenticated or unauthorized context' },
        { status: 401 }
      );
    }

    const resolvedParams = await Promise.resolve(context.params);
    const listingId = resolvedParams.id;

    if (!listingId) {
      return NextResponse.json(
        { success: false, message: 'Listing ID is required' },
        { status: 400 }
      );
    }

    const supabase = getSupabaseAdmin();

    // Try atomic RPC first with FOR UPDATE concurrency lock
    try {
      const { data: rpcData, error: rpcErr } = await supabase.rpc('delete_owner_listing', {
        p_listing_id: listingId,
        p_owner_id: owner.id,
      });

      if (!rpcErr && rpcData && typeof rpcData === 'object') {
        if (!rpcData.success) {
          const status = rpcData.code === 'NOT_FOUND' ? 404
            : rpcData.code === 'FORBIDDEN' ? 403
            : rpcData.code === 'LISTING_HAS_FUTURE_BOOKINGS' ? 409
            : 400;
          return NextResponse.json(rpcData, { status });
        }

        try {
          revalidatePath('/owner/listings');
          revalidatePath(`/listings/${listingId}`);
          revalidatePath('/');
          revalidatePath('/search');
          revalidatePath('/stores');
        } catch {
          // Non-blocking
        }

        return NextResponse.json({ success: true }, { status: 200 });
      }
    } catch {
      // Fall through to direct queries
    }

    // 1. Fetch listing to validate ownership and state
    const { data: listing, error: fetchErr } = await supabase
      .from('listings')
      .select('id, owner_id, status, is_published')
      .eq('id', listingId)
      .maybeSingle();

    if (fetchErr || !listing) {
      return NextResponse.json(
        { success: false, message: 'Listing not found' },
        { status: 404 }
      );
    }

    // Ownership check (unless ADMIN)
    const isAdmin = owner.role === 'ADMIN' || owner.role === 'SUPER_ADMIN';
    if (listing.owner_id !== owner.id && !isAdmin) {
      return NextResponse.json(
        { success: false, message: 'You do not own this listing' },
        { status: 403 }
      );
    }

    // Already deleted check
    if (listing.status === 'deleted') {
      return NextResponse.json(
        { success: false, message: 'Listing is already deleted' },
        { status: 400 }
      );
    }

    // 2. Guardrail: verify no future or active bookings exist
    const hasFuture = await checkListingHasFutureBookings(listingId);
    if (hasFuture) {
      return NextResponse.json(
        {
          success: false,
          code: 'LISTING_HAS_FUTURE_BOOKINGS',
          message: 'This item has upcoming bookings. Turn off new bookings instead.',
        },
        { status: 409 }
      );
    }

    // 3. Soft-delete listing
    const now = new Date().toISOString();
    const { error: updateErr } = await supabase
      .from('listings')
      .update({
        status: 'deleted',
        is_bookable: false,
        is_published: false,
        is_available: false,
        deleted_at: now,
        updated_at: now,
      })
      .eq('id', listingId);

    if (updateErr) {
      console.error('[DELETE /api/owner/listings/:id] Soft delete failed:', updateErr);
      return NextResponse.json(
        { success: false, message: updateErr.message || 'Failed to delete listing' },
        { status: 500 }
      );
    }

    // 4. Invalidate caches and pages
    try {
      revalidatePath('/owner/listings');
      revalidatePath(`/listings/${listingId}`);
      revalidatePath('/');
      revalidatePath('/search');
      revalidatePath('/stores');
    } catch {
      // Non-blocking in local test runner
    }

    return NextResponse.json({ success: true }, { status: 200 });
  } catch (err: any) {
    console.error('[DELETE /api/owner/listings/:id] Unexpected error:', err);
    return NextResponse.json(
      { success: false, message: err?.message || 'Internal server error' },
      { status: 500 }
    );
  }
}
