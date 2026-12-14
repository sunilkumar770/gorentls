import { NextRequest, NextResponse } from 'next/server';
import { revalidatePath } from 'next/cache';
import { getSupabaseAdminClient } from '@/lib/supabase-admin';
import { requireOwnerWithError } from '@/lib/requireOwner';
import { checkListingHasFutureBookings } from '@/lib/listingBookings';
import { draftListingSchema, formatZodIssueMessage, normalizeLegacyCategory, vehicleListingSchema } from '@/lib/validations/vehicleListing';

export const dynamic = 'force-dynamic';

function normStr(value: unknown): string | null {
  if (value === null || value === undefined) return null;
  const trimmed = String(value).trim();
  return trimmed.length === 0 ? null : trimmed;
}

function normNum(value: unknown): number | null {
  if (value === null || value === undefined || value === '') return null;
  const parsed = Number(value);
  return Number.isFinite(parsed) ? parsed : null;
}

function normDate(value: unknown): string | null {
  const s = normStr(value);
  if (!s) return null;
  const ms = Date.parse(s);
  return Number.isFinite(ms) ? new Date(ms).toISOString() : s;
}

export async function DELETE(
  req: NextRequest,
  context: { params: Promise<{ id: string }> }
) {
  try {
    const { owner, errorResponse } = await requireOwnerWithError(req);
    if (!owner) {
      return (
        errorResponse ||
        NextResponse.json(
          { success: false, message: 'Unauthenticated or unauthorized context' },
          { status: 401 }
        )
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

    const supabase = getSupabaseAdminClient();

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
        { success: false, message: 'Failed to delete listing' },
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
      { success: false, message: 'Internal server error' },
      { status: 500 }
    );
  }
}

export async function PATCH(
  req: NextRequest,
  context: { params: Promise<{ id: string }> }
) {
  try {
    const { owner, errorResponse } = await requireOwnerWithError(req);
    if (!owner) {
      return (
        errorResponse ||
        NextResponse.json(
          { success: false, message: 'Unauthenticated or unauthorized context' },
          { status: 401 }
        )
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

    let body: any = {};
    try {
      body = await req.json();
    } catch {
      return NextResponse.json(
        { success: false, message: 'Invalid JSON request payload' },
        { status: 400 }
      );
    }

    const supabase = getSupabaseAdminClient();
    const { data: existing, error: fetchErr } = await supabase
      .from('listings')
      .select('*')
      .eq('id', listingId)
      .maybeSingle();

    if (fetchErr || !existing) {
      return NextResponse.json(
        { success: false, message: 'Listing not found' },
        { status: 404 }
      );
    }

    if (existing.status === 'deleted' || existing.deleted_at != null) {
      return NextResponse.json(
        { success: false, message: 'Listing not found or has been deleted' },
        { status: 404 }
      );
    }

    const isAdmin = owner.role === 'ADMIN' || owner.role === 'SUPER_ADMIN';
    if (existing.owner_id !== owner.id && !isAdmin) {
      return NextResponse.json(
        { success: false, message: 'You do not own this listing' },
        { status: 403 }
      );
    }

    const submitForVerification = body.submitForVerification === true;
    const saveAsDraft = body.saveAsDraft === true || (!submitForVerification && String(body.status || '').toLowerCase() === 'draft');
    const mergedCandidate = {
      title: body.title ?? existing.title,
      description: body.description !== undefined ? body.description : existing.description,
      category: body.category ?? existing.category,
      vehicle_subtype: body.vehicle_subtype !== undefined ? body.vehicle_subtype : existing.vehicle_subtype,
      seating_capacity: body.seating_capacity !== undefined ? body.seating_capacity : existing.seating_capacity,
      has_ac: body.has_ac !== undefined ? body.has_ac : existing.has_ac,
      driver_option: body.driver_option !== undefined ? body.driver_option : existing.driver_option,
      daily_km_limit: body.daily_km_limit !== undefined ? body.daily_km_limit : existing.daily_km_limit,
      extra_km_rate: body.extra_km_rate !== undefined ? body.extra_km_rate : existing.extra_km_rate,
      fuel_type: body.fuel_type !== undefined ? body.fuel_type : existing.fuel_type,
      transmission: body.transmission !== undefined ? body.transmission : existing.transmission,
      registration_number: body.registration_number !== undefined ? body.registration_number : existing.registration_number,
      permit_type: body.permit_type !== undefined ? body.permit_type : existing.permit_type,
      permit_expiry: body.permit_expiry !== undefined ? body.permit_expiry : existing.permit_expiry,
      insurance_expiry: body.insurance_expiry !== undefined ? body.insurance_expiry : existing.insurance_expiry,
      fitness_expiry: body.fitness_expiry !== undefined ? body.fitness_expiry : existing.fitness_expiry,
      price_per_day: body.price_per_day !== undefined ? Number(body.price_per_day) : Number(existing.price_per_day ?? 0),
      security_deposit: body.security_deposit !== undefined ? Number(body.security_deposit) : Number(existing.security_deposit ?? 0),
      offers_self_drive: body.offers_self_drive !== undefined ? body.offers_self_drive : existing.offers_self_drive,
      offers_with_driver: body.offers_with_driver !== undefined ? body.offers_with_driver : existing.offers_with_driver,
      self_drive_price_per_day: body.self_drive_price_per_day !== undefined ? (body.self_drive_price_per_day !== null ? Number(body.self_drive_price_per_day) : null) : existing.self_drive_price_per_day,
      with_driver_price_per_day: body.with_driver_price_per_day !== undefined ? (body.with_driver_price_per_day !== null ? Number(body.with_driver_price_per_day) : null) : existing.with_driver_price_per_day,
      driver_notes: body.driver_notes !== undefined ? body.driver_notes : existing.driver_notes,
      location: body.location !== undefined ? body.location : existing.location,
      city: body.city !== undefined ? body.city : existing.city,
      images: body.images !== undefined ? body.images : existing.images,
    };

    const schema = submitForVerification || (!saveAsDraft && existing.is_published) ? vehicleListingSchema : draftListingSchema;
    const validationResult = schema.safeParse(mergedCandidate);
    if (!validationResult.success) {
      const fieldErrors: Record<string, string[]> = {};
      for (const issue of validationResult.error.issues) {
        const key = issue.path.join('.') || '_form';
        if (!fieldErrors[key]) fieldErrors[key] = [];
        fieldErrors[key].push(formatZodIssueMessage(issue));
      }
      const firstErrorMessage = validationResult.error.issues?.[0]
        ? formatZodIssueMessage(validationResult.error.issues[0])
        : 'Please complete all required vehicle details before submitting for verification.';
      return NextResponse.json(
        {
          success: false,
          message: firstErrorMessage,
          errors: fieldErrors,
        },
        { status: 400 }
      );
    }

    const validData = validationResult.data;
    const effectivePrice = Number(validData.price_per_day ?? existing.price_per_day ?? 0);
    const effectiveDeposit = Number(validData.security_deposit ?? existing.security_deposit ?? 0);

    const nextVerificationStatus = submitForVerification
      ? existing.verification_status === 'VERIFIED'
        ? 'VERIFIED'
        : 'PENDING'
      : existing.verification_status ?? null;

    const effectiveSelfDrivePrice =
      validData.self_drive_price_per_day != null
        ? Number(validData.self_drive_price_per_day)
        : effectivePrice;
    const effectiveWithDriverPrice =
      validData.with_driver_price_per_day != null
        ? Number(validData.with_driver_price_per_day)
        : Math.round(effectivePrice * 1.35);

    const updatePayload: Record<string, unknown> = {
      title: validData.title,
      description: validData.description ?? null,
      category: validData.category,
      type: validData.vehicle_subtype || validData.category,
      vehicle_subtype: validData.vehicle_subtype || null,
      seating_capacity: validData.seating_capacity ?? null,
      has_ac: validData.has_ac ?? true,
      driver_option: validData.driver_option ?? null,
      daily_km_limit: validData.daily_km_limit ?? null,
      extra_km_rate: validData.extra_km_rate ?? null,
      fuel_type: validData.fuel_type || null,
      transmission: validData.transmission || null,
      registration_number: validData.registration_number || null,
      permit_type: validData.permit_type || 'NOT_APPLICABLE',
      permit_expiry: validData.permit_expiry || null,
      insurance_expiry: validData.insurance_expiry || null,
      fitness_expiry: validData.fitness_expiry || null,
      price_per_day: effectivePrice,
      security_deposit: effectiveDeposit,
      offers_self_drive: validData.offers_self_drive ?? (existing.offers_self_drive ?? false),
      offers_with_driver: validData.offers_with_driver ?? (existing.offers_with_driver ?? false),
      self_drive_price_per_day: validData.self_drive_price_per_day !== undefined ? validData.self_drive_price_per_day : (existing.self_drive_price_per_day ?? null),
      with_driver_price_per_day: validData.with_driver_price_per_day !== undefined ? validData.with_driver_price_per_day : (existing.with_driver_price_per_day ?? null),
      driver_notes: validData.driver_notes !== undefined ? (validData.driver_notes || null) : (existing.driver_notes ?? null),
      self_drive_rate_paise: Math.round(effectiveSelfDrivePrice * 100),
      with_driver_rate_paise: Math.round(effectiveWithDriverPrice * 100),
      deposit_paise: Math.round(effectiveDeposit * 100),
      location: validData.location ?? null,
      city: validData.city ?? null,
      images: validData.images ?? [],
      verification_status: nextVerificationStatus,
      updated_at: new Date().toISOString(),
    };

    if (saveAsDraft) {
      updatePayload.status = 'draft';
      updatePayload.is_published = false;
      updatePayload.is_bookable = false;
    }

    if (body.specifications && typeof body.specifications === 'object') {
      updatePayload.specifications = body.specifications;
    }

    if (body.is_available !== undefined) {
      updatePayload.is_available = Boolean(body.is_available);
    }

    const optionalFields = [
      'state',
      'map_url',
      'latitude',
      'longitude',
      'formatted_address',
      'place_id',
      'locality',
      'postal_code',
      'landmark',
      'address_source',
      'is_address_verified',
    ] as const;
    for (const field of optionalFields) {
      if (body[field] !== undefined) {
        updatePayload[field] = body[field];
      }
    }

    const regulatoryChanged =
      normStr(normalizeLegacyCategory(updatePayload.category)) !== normStr(normalizeLegacyCategory(existing.category)) ||
      normStr(updatePayload.vehicle_subtype) !== normStr(existing.vehicle_subtype) ||
      normNum(updatePayload.seating_capacity) !== normNum(existing.seating_capacity) ||
      normStr(updatePayload.driver_option) !== normStr(existing.driver_option) ||
      normStr(updatePayload.registration_number) !== normStr(existing.registration_number) ||
      normStr(updatePayload.permit_type) !== (normStr(existing.permit_type) ?? 'NOT_APPLICABLE') ||
      normDate(updatePayload.permit_expiry) !== normDate(existing.permit_expiry) ||
      normDate(updatePayload.insurance_expiry) !== normDate(existing.insurance_expiry) ||
      normDate(updatePayload.fitness_expiry) !== normDate(existing.fitness_expiry);

    const requiresReverification =
      !isAdmin && existing.verification_status === 'VERIFIED' && regulatoryChanged;

    if (requiresReverification) {
      updatePayload.verification_status = 'PENDING';
      updatePayload.is_published = false;
    }

    const { data: updatedListing, error: updateErr } = await supabase
      .from('listings')
      .update(updatePayload)
      .eq('id', listingId)
      .select('*')
      .single();

    if (updateErr) {
      console.error('[PATCH /api/owner/listings/[id]] Update error:', updateErr);
      return NextResponse.json(
        { success: false, message: 'Failed to update listing' },
        { status: 500 }
      );
    }

    try {
      revalidatePath('/owner/listings');
      revalidatePath('/owner/drafts');
      revalidatePath(`/listings/${listingId}`);
    } catch {
      // Non-blocking
    }

    return NextResponse.json(
      {
        success: true,
        listing: updatedListing,
        message: requiresReverification
          ? 'Vehicle regulatory details updated. Listing has been queued for re-verification before going live again.'
          : submitForVerification
            ? 'Submitted for verification! Our compliance team will review your vehicle details.'
            : 'Draft updated successfully.',
      },
      { status: 200 }
    );
  } catch (err: any) {
    console.error('[PATCH /api/owner/listings/[id]] Unexpected error:', err);
    return NextResponse.json(
      { success: false, message: 'Internal server error' },
      { status: 500 }
    );
  }
}
