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
      const { data: rpcData, error: rpcErr } = await supabase.rpc('restore_owner_listing', {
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

        await supabase
          .from('listings')
          .update({ is_published: true, is_available: true })
          .eq('id', listingId);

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
          status: 'active',
          is_bookable: true,
        }, { status: 200 });
      }
    } catch {
      // Fall through to direct query
    }

    // 1. Fetch listing to validate ownership and state
    const { data: listing, error: fetchErr } = await supabase
      .from('listings')
      .select('id, owner_id, status, state, location')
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

    if (listing.status !== 'archived') {
      return NextResponse.json(
        { success: false, message: 'Only archived listings can be restored' },
        { status: 400 }
      );
    }

    // Evaluate listing compliance gate before activating
    const { evaluateListingActivationGate } = await import('@/lib/compliance/gates');
    const gateResult = await evaluateListingActivationGate(
      listing.owner_id,
      listing.state || listing.location || '36'
    );
    if (!gateResult.allowed) {
      return NextResponse.json(
        { success: false, message: `Listing activation blocked: ${gateResult.reason}` },
        { status: 403 }
      );
    }

    // 2. Set status='active', is_published=true, is_available=true, is_bookable=true, archived_at=null
    const now = new Date().toISOString();
    const { error: updateErr } = await supabase
      .from('listings')
      .update({
        status: 'active',
        is_published: true,
        is_available: true,
        is_bookable: true,
        archived_at: null,
        updated_at: now,
      })
      .eq('id', listingId);

    if (updateErr) {
      console.error('[PATCH /api/owner/listings/:id/restore] Update failed:', updateErr);
      return NextResponse.json(
        { success: false, message: 'Failed to restore listing' },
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
      status: 'active',
      is_bookable: true,
    }, { status: 200 });
  } catch (err: any) {
    console.error('[PATCH /api/owner/listings/:id/restore] Unexpected error:', err);
    return NextResponse.json(
      { success: false, message: 'Internal server error' },
      { status: 500 }
    );
  }
}
