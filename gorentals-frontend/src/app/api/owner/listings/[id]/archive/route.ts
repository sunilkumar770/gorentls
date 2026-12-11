import { NextRequest, NextResponse } from 'next/server';
import { revalidatePath } from 'next/cache';
import { createClient } from '@supabase/supabase-js';
import { requireOwner } from '@/lib/requireOwner';

export const dynamic = 'force-dynamic';

function getSupabaseAdmin() {
  return createClient(
    process.env.NEXT_PUBLIC_SUPABASE_URL!,
    process.env.SUPABASE_SERVICE_ROLE_KEY!
  );
}

export async function PATCH(
  req: NextRequest,
  context: { params: Promise<{ id: string }> }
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
      const { data: rpcData, error: rpcErr } = await supabase.rpc('archive_owner_listing', {
        p_listing_id: listingId,
        p_owner_id: owner.id,
      });

      if (!rpcErr && rpcData && typeof rpcData === 'object') {
        if (!rpcData.success) {
          const status = rpcData.code === 'NOT_FOUND' ? 404
            : rpcData.code === 'FORBIDDEN' ? 403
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

        return NextResponse.json({
          success: true,
          status: 'archived',
          is_bookable: false,
        }, { status: 200 });
      }
    } catch {
      // Fall through to direct query
    }

    // 1. Fetch listing to validate ownership and state
    const { data: listing, error: fetchErr } = await supabase
      .from('listings')
      .select('id, owner_id, status')
      .eq('id', listingId)
      .maybeSingle();

    if (fetchErr || !listing) {
      return NextResponse.json(
        { success: false, message: 'Listing not found' },
        { status: 404 }
      );
    }

    const isAdmin = owner.role === 'ADMIN' || owner.role === 'SUPER_ADMIN';
    if (listing.owner_id !== owner.id && !isAdmin) {
      return NextResponse.json(
        { success: false, message: 'You do not own this listing' },
        { status: 403 }
      );
    }

    if (listing.status === 'deleted') {
      return NextResponse.json(
        { success: false, message: 'Cannot archive a deleted listing' },
        { status: 400 }
      );
    }

    // 2. Set status='archived', is_published=false, is_available=false, is_bookable=false, archived_at=now()
    const now = new Date().toISOString();
    const { error: updateErr } = await supabase
      .from('listings')
      .update({
        status: 'archived',
        is_published: false,
        is_available: false,
        is_bookable: false,
        archived_at: now,
        updated_at: now,
      })
      .eq('id', listingId);

    if (updateErr) {
      console.error('[PATCH /api/owner/listings/:id/archive] Update failed:', updateErr);
      return NextResponse.json(
        { success: false, message: 'Failed to archive listing' },
        { status: 500 }
      );
    }

    // 3. Invalidate caches and pages
    try {
      revalidatePath('/owner/listings');
      revalidatePath(`/listings/${listingId}`);
      revalidatePath('/');
      revalidatePath('/search');
      revalidatePath('/stores');
    } catch {
      // Non-blocking in local test runner
    }

    return NextResponse.json({
      success: true,
      status: 'archived',
      is_bookable: false,
    }, { status: 200 });
  } catch (err: any) {
    console.error('[PATCH /api/owner/listings/:id/archive] Unexpected error:', err);
    return NextResponse.json(
      { success: false, message: 'Internal server error' },
      { status: 500 }
    );
  }
}
