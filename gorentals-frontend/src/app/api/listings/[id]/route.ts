import { NextRequest, NextResponse } from 'next/server';
import { getSupabaseAdminClient } from '@/lib/supabase';
import { verifyHybridRequestAuth } from '@/lib/auth/verifyHybridRequestAuth';
import { checkListingHasFutureBookings } from '@/lib/listingBookings';

export const dynamic = 'force-dynamic';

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
      .select('*')
      .eq('id', id)
      .neq('status', 'deleted')
      .maybeSingle();

    if (error || !listing) {
      return NextResponse.json({ error: 'Not Found', message: 'Listing not found' }, { status: 404 });
    }

    return NextResponse.json({ success: true, listing });
  } catch (err: any) {
    console.error('[GET /api/listings/[id]] Unexpected error:', err);
    return NextResponse.json({ error: 'Internal Server Error', message: err.message }, { status: 500 });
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

    const { auth, errorResponse } = await verifyHybridRequestAuth(req);
    if (errorResponse || !auth) {
      return errorResponse || NextResponse.json({ error: 'Unauthorized', message: 'Authentication required' }, { status: 401 });
    }

    const supabase = getSupabaseAdminClient();

    // Fetch existing listing
    const { data: existing, error: fetchErr } = await supabase
      .from('listings')
      .select('*')
      .eq('id', id)
      .neq('status', 'deleted')
      .maybeSingle();

    if (fetchErr || !existing) {
      return NextResponse.json({ error: 'Not Found', message: 'Listing not found' }, { status: 404 });
    }

    const isOwner = existing.owner_id === auth.user.id;
    const isAdmin = auth.role === 'ADMIN' || auth.role === 'SUPER_ADMIN';

    if (!isOwner && !isAdmin) {
      return NextResponse.json({ error: 'Forbidden', message: 'You do not have permission to edit this listing' }, { status: 403 });
    }

    const body = await req.json();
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
    if (typeof body.is_published === 'boolean') {
      updatePayload.is_published = body.is_published;
      updatePayload.status = body.is_published ? 'active' : 'draft';
    }
    if (typeof body.specifications === 'object' && body.specifications !== null) {
      updatePayload.specifications = {
        ...(existing.specifications || {}),
        ...body.specifications,
      };
    }

    const { data: updated, error: updateErr } = await supabase
      .from('listings')
      .update(updatePayload)
      .eq('id', id)
      .select('*')
      .single();

    if (updateErr) {
      console.error('[PATCH /api/listings/[id]] Update failed:', updateErr);
      return NextResponse.json({ error: 'Database Error', message: updateErr.message }, { status: 500 });
    }

    return NextResponse.json({ success: true, listing: updated });
  } catch (err: any) {
    console.error('[PATCH /api/listings/[id]] Unexpected error:', err);
    return NextResponse.json({ error: 'Internal Server Error', message: err.message }, { status: 500 });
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

    const { auth, errorResponse } = await verifyHybridRequestAuth(req);
    if (errorResponse || !auth) {
      return errorResponse || NextResponse.json({ error: 'Unauthorized', message: 'Authentication required' }, { status: 401 });
    }

    const supabase = getSupabaseAdminClient();

    const { data: existing, error: fetchErr } = await supabase
      .from('listings')
      .select('*')
      .eq('id', id)
      .maybeSingle();

    if (fetchErr || !existing) {
      return NextResponse.json({ error: 'Not Found', message: 'Listing not found' }, { status: 404 });
    }

    const isOwner = existing.owner_id === auth.user.id;
    const isAdmin = auth.role === 'ADMIN' || auth.role === 'SUPER_ADMIN';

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
    const { error: deleteErr } = await supabase
      .from('listings')
      .update({
        status: 'deleted',
        is_published: false,
        updated_at: new Date().toISOString(),
      })
      .eq('id', id);

    if (deleteErr) {
      console.error('[DELETE /api/listings/[id]] Delete failed:', deleteErr);
      return NextResponse.json({ error: 'Database Error', message: deleteErr.message }, { status: 500 });
    }

    return NextResponse.json({ success: true, message: 'Listing deleted successfully' });
  } catch (err: any) {
    console.error('[DELETE /api/listings/[id]] Unexpected error:', err);
    return NextResponse.json({ error: 'Internal Server Error', message: err.message }, { status: 500 });
  }
}
