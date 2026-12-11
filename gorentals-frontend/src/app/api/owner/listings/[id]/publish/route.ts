import { NextRequest, NextResponse } from 'next/server';
import { createClient } from '@supabase/supabase-js';
import { requireOwner } from '@/lib/requireOwner';
import { evaluateListingActivationGate, resolveListingStateCode } from '@/lib/compliance/gates';

export const dynamic = 'force-dynamic';
export const revalidate = 0;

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

    const { id } = await context.params;
    if (!id || typeof id !== 'string') {
      return NextResponse.json(
        { success: false, message: 'Missing or invalid listing ID' },
        { status: 400 }
      );
    }

    const supabase = getSupabaseAdmin();

    // 1. Fetch Authoritative Listing
    const { data: listing, error: fetchErr } = await supabase
      .from('listings')
      .select('*')
      .eq('id', id)
      .maybeSingle();

    if (fetchErr || !listing) {
      return NextResponse.json(
        { success: false, message: 'Listing not found' },
        { status: 404 }
      );
    }

    // 2. Ownership Verification
    if (listing.owner_id !== owner.id) {
      return NextResponse.json(
        { success: false, message: 'Unauthorized: You do not own this listing.' },
        { status: 403 }
      );
    }

    // 3. Category Restriction: Reject any non-travel category
    const ALLOWED_TRAVEL_CATEGORIES = new Set([
      'cars',
      'bikes',
      'vans',
      'tempo_travellers',
      'mini_buses',
      'buses',
    ]);
    const normalizedCategory = (listing.category || '').toLowerCase().trim().replace(/-/g, '_');
    if (!ALLOWED_TRAVEL_CATEGORIES.has(normalizedCategory)) {
      return NextResponse.json(
        {
          success: false,
          error: `Category '${listing.category}' is not a permitted travel vehicle category. Allowed categories: cars, bikes, vans, tempo_travellers, mini_buses, buses.`,
          reason: 'Non-travel categories cannot be published.',
        },
        { status: 403 }
      );
    }

    // 4. Verification Guard: Owners cannot self-publish unverified listings
    if (listing.verification_status !== 'VERIFIED') {
      return NextResponse.json(
        {
          success: false,
          error: 'Vehicle listing requires administrative document verification before it can be published live.',
          reason: 'Vehicle listing requires administrative document verification before it can be published live.',
        },
        { status: 403 }
      );
    }

    // 5. Server-Side Activation Gate Evaluation
    const stateCode = resolveListingStateCode(listing.state || listing.location || '36');
    const gateResult = await evaluateListingActivationGate(owner.id, stateCode);

    if (!gateResult.allowed) {
      return NextResponse.json(
        {
          success: false,
          error: gateResult.reason || 'Listing activation gate check failed.',
          reason: gateResult.reason || 'Listing activation gate check failed.',
          details: gateResult.details,
        },
        { status: 403 }
      );
    }

    // 6. Update Listing to Published/Active
    const { data: updatedListing, error: updateErr } = await supabase
      .from('listings')
      .update({
        is_published: true,
        is_available: true,
        status: 'active',
        is_bookable: true,
        archived_at: null,
        updated_at: new Date().toISOString(),
      })
      .eq('id', id)
      .select('*')
      .single();

    if (updateErr) {
      console.error('[PATCH /api/owner/listings/[id]/publish] Update error:', updateErr);
      if (
        updateErr.code === 'P0001' ||
        updateErr.message?.includes('CANNOT_PUBLISH_UNAPPROVED_OWNER')
      ) {
        return NextResponse.json(
          {
            success: false,
            error: 'Owner identity and store onboarding must be approved before publishing listings.',
            message: 'Owner identity and store onboarding must be approved before publishing listings.',
          },
          { status: 403 }
        );
      }
      return NextResponse.json(
        { success: false, message: 'Failed to update listing publication status.' },
        { status: 500 }
      );
    }

    return NextResponse.json({
      success: true,
      listing: updatedListing,
      message: 'Listing activated and published successfully.',
    });
  } catch (err: any) {
    console.error('[PATCH /api/owner/listings/[id]/publish] Unexpected error:', err);
    return NextResponse.json(
      { success: false, message: 'Internal server error' },
      { status: 500 }
    );
  }
}

// Action alias: allow both POST and PATCH for standard API clients
export const POST = PATCH;

