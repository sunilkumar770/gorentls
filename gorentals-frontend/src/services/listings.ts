 
// src/services/listings.ts — COMPLETE HYBRID FILE
// Supports both direct Supabase query and Spring Boot API fallback

import { supabase } from '@/lib/supabase';
import { getTodayIST } from '@/lib/date-utils';
import type { Listing, SearchFilters } from '@/types';

function resolveListingImageUrls(rawImages: unknown): string[] {
  if (!Array.isArray(rawImages)) return [];
  const supabaseUrl = process.env.NEXT_PUBLIC_SUPABASE_URL || 'https://placeholder.supabase.co';
  return rawImages
    .filter((url): url is string => typeof url === 'string' && url.trim().length > 0)
    .map((url) =>
      !/^https?:\/\//i.test(url) ? `${supabaseUrl}/storage/v1/object/public/listing-images/${url}` : url
    );
}

export function mapListingResponse(data: any): Listing {
  if (!data) return {} as Listing;

  // Detect backend DTO vs Supabase Row
  const isBackend = 'pricePerDay' in data || 'owner' in data;

  if (isBackend) {
    const ownerData = data.owner;
    const resolvedUrls = resolveListingImageUrls(data.images);
    return {
      id:               String(data.id),
      owner_id:         ownerData ? String(ownerData.id) : undefined,
      title:            data.title ?? '',
      description:      data.description ?? null,
      category:         data.category ?? '',
      subcategory:      data.type ?? null,
      specifications:   data.specifications || null,
      price_per_day:    Number(data.pricePerDay) || 0,
      security_deposit: Number(data.securityDeposit) || 0,
      city:             data.city ?? null,
      state:            data.state ?? null,
      location:         data.location ?? null,
      map_url:          data.mapUrl ?? data.map_url ?? null,
      latitude:         data.latitude !== undefined && data.latitude !== null ? Number(data.latitude) : null,
      longitude:        data.longitude !== undefined && data.longitude !== null ? Number(data.longitude) : null,
      is_published:     data.isPublished === true,
      is_available:     data.isAvailable !== false,
      status:           (data.status ? String(data.status).toLowerCase() : (data.isPublished ? 'active' : 'draft')),
      is_bookable:      data.isBookable !== false,
      archived_at:      data.archivedAt ?? data.archived_at ?? null,
      deleted_at:       data.deletedAt ?? data.deleted_at ?? null,
      has_future_bookings: Boolean(data.hasFutureBookings ?? data.has_future_bookings),
      next_booking_date: data.nextBookingDate ?? data.next_booking_date ?? null,
      created_at:       data.createdAt ?? new Date().toISOString(),
      images:           resolvedUrls,
      listing_images: resolvedUrls.map((imageUrl: string, idx: number) => ({
        id:            `${data.id}-img-${idx}`,
        image_url:     imageUrl,
      })),
      owner: ownerData
        ? {
            id:        String(ownerData.id),
            fullName:  ownerData.fullName ?? 'GoRentls User',
            email:     ownerData.email ?? '',
            kycStatus: ownerData.kycStatus ?? 'PENDING',
          }
        : undefined,
      stores: ownerData
        ? {
            id:                  String(ownerData.id),
            store_name:          ownerData.fullName ?? 'GoRentls Store',
            store_city:          data.city ?? 'Hyderabad',
            verification_status: 'verified',
          }
        : undefined,
      blocked_dates: data.blocked_dates || [],
      fleet_total_units: data.fleet_total_units !== undefined && data.fleet_total_units !== null ? Number(data.fleet_total_units) : undefined,
      fleet_active_units: data.fleet_active_units !== undefined && data.fleet_active_units !== null ? Number(data.fleet_active_units) : undefined,
      total_ratings: Number(data.totalRatings || data.total_ratings) || 0,
      rating_count: Number(data.ratingCount || data.rating_count) || 0,
      offers_self_drive: data.offersSelfDrive !== undefined ? Boolean(data.offersSelfDrive) : (data.offers_self_drive !== undefined ? Boolean(data.offers_self_drive) : undefined),
      offers_with_driver: data.offersWithDriver !== undefined ? Boolean(data.offersWithDriver) : (data.offers_with_driver !== undefined ? Boolean(data.offers_with_driver) : undefined),
      self_drive_price_per_day: data.selfDrivePricePerDay !== undefined && data.selfDrivePricePerDay !== null ? Number(data.selfDrivePricePerDay) : (data.self_drive_price_per_day !== undefined && data.self_drive_price_per_day !== null ? Number(data.self_drive_price_per_day) : null),
      with_driver_price_per_day: data.withDriverPricePerDay !== undefined && data.withDriverPricePerDay !== null ? Number(data.withDriverPricePerDay) : (data.with_driver_price_per_day !== undefined && data.with_driver_price_per_day !== null ? Number(data.with_driver_price_per_day) : null),
      driver_notes: data.driverNotes ?? data.driver_notes ?? null,
      offersSelfDrive: data.offersSelfDrive !== undefined ? Boolean(data.offersSelfDrive) : (data.offers_self_drive !== undefined ? Boolean(data.offers_self_drive) : undefined),
      offersWithDriver: data.offersWithDriver !== undefined ? Boolean(data.offersWithDriver) : (data.offers_with_driver !== undefined ? Boolean(data.offers_with_driver) : undefined),
      selfDrivePricePerDay: data.selfDrivePricePerDay !== undefined && data.selfDrivePricePerDay !== null ? Number(data.selfDrivePricePerDay) : (data.self_drive_price_per_day !== undefined && data.self_drive_price_per_day !== null ? Number(data.self_drive_price_per_day) : null),
      withDriverPricePerDay: data.withDriverPricePerDay !== undefined && data.withDriverPricePerDay !== null ? Number(data.withDriverPricePerDay) : (data.with_driver_price_per_day !== undefined && data.with_driver_price_per_day !== null ? Number(data.with_driver_price_per_day) : null),
      driverNotes: data.driverNotes ?? data.driver_notes ?? null,
      vehicle_subtype: data.vehicleSubtype ?? data.vehicle_subtype ?? null,
      seating_capacity: data.seatingCapacity !== undefined && data.seatingCapacity !== null ? Number(data.seatingCapacity) : (data.seating_capacity !== undefined && data.seating_capacity !== null ? Number(data.seating_capacity) : null),
      has_ac: data.hasAc !== undefined ? Boolean(data.hasAc) : (data.has_ac !== undefined ? Boolean(data.has_ac) : true),
      driver_option: data.driverOption ?? data.driver_option ?? null,
      daily_km_limit: data.dailyKmLimit ?? data.daily_km_limit ?? null,
      extra_km_rate: data.extraKmRate !== undefined && data.extraKmRate !== null ? Number(data.extraKmRate) : (data.extra_km_rate !== undefined && data.extra_km_rate !== null ? Number(data.extra_km_rate) : null),
      fuel_type: data.fuelType ?? data.fuel_type ?? null,
      transmission: data.transmission ?? null,
      registration_number: data.registrationNumber ?? data.registration_number ?? null,
      permit_type: data.permitType ?? data.permit_type ?? null,
      verification_status: data.verificationStatus ?? data.verification_status ?? null,
      previous_status: data.previousStatus ?? data.previous_status ?? null,
      advance_pct: data.advancePct !== undefined && data.advancePct !== null ? Number(data.advancePct) : (data.advance_pct !== undefined && data.advance_pct !== null ? Number(data.advance_pct) : 0.20),
      self_drive_rate_paise: data.selfDriveRatePaise !== undefined && data.selfDriveRatePaise !== null ? Number(data.selfDriveRatePaise) : (data.self_drive_rate_paise !== undefined && data.self_drive_rate_paise !== null ? Number(data.self_drive_rate_paise) : null),
      with_driver_rate_paise: data.withDriverRatePaise !== undefined && data.withDriverRatePaise !== null ? Number(data.withDriverRatePaise) : (data.with_driver_rate_paise !== undefined && data.with_driver_rate_paise !== null ? Number(data.with_driver_rate_paise) : null),
      deposit_paise: data.depositPaise !== undefined && data.depositPaise !== null ? Number(data.depositPaise) : (data.deposit_paise !== undefined && data.deposit_paise !== null ? Number(data.deposit_paise) : null),
      min_rental_days: data.minRentalDays !== undefined && data.minRentalDays !== null ? Number(data.minRentalDays) : (data.min_rental_days !== undefined && data.min_rental_days !== null ? Number(data.min_rental_days) : 1),
    };
  }

  // Supabase Row mapping
  const ownerData = data.users_public || data.users;
  const profiles = ownerData?.user_profiles;
  const profileDetails = Array.isArray(profiles) ? profiles[0] : profiles;

  return {
    id:               String(data.id),
    owner_id:         data.owner_id ? String(data.owner_id) : undefined,
    title:            data.title ?? '',
    description:      data.description ?? null,
    category:         data.category ?? '',
    subcategory:      data.type ?? null,
    specifications:   data.specifications || null,
    price_per_day:    Number(data.price_per_day) || 0,
    security_deposit: Number(data.security_deposit) || 0,
    offers_self_drive: data.offers_self_drive !== undefined ? Boolean(data.offers_self_drive) : (data.offersSelfDrive !== undefined ? Boolean(data.offersSelfDrive) : undefined),
    offers_with_driver: data.offers_with_driver !== undefined ? Boolean(data.offers_with_driver) : (data.offersWithDriver !== undefined ? Boolean(data.offersWithDriver) : undefined),
    self_drive_price_per_day: data.self_drive_price_per_day !== undefined && data.self_drive_price_per_day !== null ? Number(data.self_drive_price_per_day) : (data.selfDrivePricePerDay !== undefined && data.selfDrivePricePerDay !== null ? Number(data.selfDrivePricePerDay) : null),
    with_driver_price_per_day: data.with_driver_price_per_day !== undefined && data.with_driver_price_per_day !== null ? Number(data.with_driver_price_per_day) : (data.withDriverPricePerDay !== undefined && data.withDriverPricePerDay !== null ? Number(data.withDriverPricePerDay) : null),
    driver_notes:     data.driver_notes ?? data.driverNotes ?? null,
    offersSelfDrive:  data.offers_self_drive !== undefined ? Boolean(data.offers_self_drive) : (data.offersSelfDrive !== undefined ? Boolean(data.offersSelfDrive) : undefined),
    offersWithDriver: data.offers_with_driver !== undefined ? Boolean(data.offers_with_driver) : (data.offersWithDriver !== undefined ? Boolean(data.offersWithDriver) : undefined),
    selfDrivePricePerDay: data.self_drive_price_per_day !== undefined && data.self_drive_price_per_day !== null ? Number(data.self_drive_price_per_day) : (data.selfDrivePricePerDay !== undefined && data.selfDrivePricePerDay !== null ? Number(data.selfDrivePricePerDay) : null),
    withDriverPricePerDay: data.with_driver_price_per_day !== undefined && data.with_driver_price_per_day !== null ? Number(data.with_driver_price_per_day) : (data.withDriverPricePerDay !== undefined && data.withDriverPricePerDay !== null ? Number(data.withDriverPricePerDay) : null),
    driverNotes:      data.driver_notes ?? data.driverNotes ?? null,
    city:             data.city ?? null,
    state:            data.state ?? null,
    location:         data.location ?? null,
    map_url:          data.map_url ?? null,
    latitude:         data.latitude !== undefined && data.latitude !== null ? Number(data.latitude) : null,
    longitude:        data.longitude !== undefined && data.longitude !== null ? Number(data.longitude) : null,
    formatted_address: data.formatted_address ?? null,
    place_id:         data.place_id ?? null,
    locality:         data.locality ?? null,
    postal_code:      data.postal_code ?? null,
    landmark:         data.landmark ?? null,
    address_source:   data.address_source ?? 'manual',
    is_address_verified: data.is_address_verified === true,
    address_verified_at: data.address_verified_at ?? null,
    is_published:     data.is_published === true,
    is_available:     data.is_available !== false,
    status:           (data.status ? String(data.status).toLowerCase() : (data.is_published ? 'active' : 'draft')),
    is_bookable:      data.is_bookable !== false,
    vehicle_subtype:  data.vehicle_subtype ?? null,
    seating_capacity: data.seating_capacity !== undefined && data.seating_capacity !== null ? Number(data.seating_capacity) : null,
    has_ac:           data.has_ac !== undefined ? Boolean(data.has_ac) : true,
    driver_option:    data.driver_option ?? null,
    daily_km_limit:   data.daily_km_limit !== undefined && data.daily_km_limit !== null ? Number(data.daily_km_limit) : null,
    extra_km_rate:    data.extra_km_rate !== undefined && data.extra_km_rate !== null ? Number(data.extra_km_rate) : null,
    fuel_type:        data.fuel_type ?? null,
    transmission:     data.transmission ?? null,
    registration_number: data.registration_number ?? null,
    permit_type:      data.permit_type ?? null,
    permit_expiry:    data.permit_expiry ?? null,
    insurance_expiry: data.insurance_expiry ?? null,
    fitness_expiry:   data.fitness_expiry ?? null,
    verification_status: data.verification_status ?? null,
    previous_status:  data.previous_status ?? null,
    archived_at:      data.archived_at ?? null,
    deleted_at:       data.deleted_at ?? null,
    has_future_bookings: Boolean(data.has_future_bookings),
    next_booking_date: data.next_booking_date ? String(data.next_booking_date) : null,
    created_at:       data.created_at ?? new Date().toISOString(),
    images:           resolveListingImageUrls(data.images),
    listing_images: resolveListingImageUrls(data.images).map((imageUrl: string, idx: number) => ({
      id:            `${data.id}-img-${idx}`,
      image_url:     imageUrl,
    })),
    owner: ownerData
      ? {
          id:        String(ownerData.id),
          fullName:  ownerData.full_name ?? 'GoRentls User',
          email:     ownerData.email ?? '',
          kycStatus: ownerData.kyc_status ?? profileDetails?.kyc_status ?? 'PENDING',
        }
      : undefined,
    stores: ownerData
      ? {
          id:                  String(ownerData.id),
          store_name:          ownerData.full_name ?? 'GoRentls Store',
          store_city:          data.city ?? 'Hyderabad',
          verification_status: 'verified',
        }
      : undefined,
    blocked_dates: data.blocked_dates || [],
    fleet_total_units: data.fleet_total_units !== undefined && data.fleet_total_units !== null ? Number(data.fleet_total_units) : undefined,
    fleet_active_units: data.fleet_active_units !== undefined && data.fleet_active_units !== null ? Number(data.fleet_active_units) : undefined,
    total_ratings: Number(data.total_ratings) || 0,
    rating_count: Number(data.rating_count) || 0,
    advance_pct: data.advance_pct !== undefined && data.advance_pct !== null ? Number(data.advance_pct) : (data.advancePct !== undefined && data.advancePct !== null ? Number(data.advancePct) : 0.20),
    self_drive_rate_paise: data.self_drive_rate_paise !== undefined && data.self_drive_rate_paise !== null ? Number(data.self_drive_rate_paise) : (data.selfDriveRatePaise !== undefined && data.selfDriveRatePaise !== null ? Number(data.selfDriveRatePaise) : null),
    with_driver_rate_paise: data.with_driver_rate_paise !== undefined && data.with_driver_rate_paise !== null ? Number(data.with_driver_rate_paise) : (data.withDriverRatePaise !== undefined && data.withDriverRatePaise !== null ? Number(data.withDriverRatePaise) : null),
    deposit_paise: data.deposit_paise !== undefined && data.deposit_paise !== null ? Number(data.deposit_paise) : (data.depositPaise !== undefined && data.depositPaise !== null ? Number(data.depositPaise) : null),
    min_rental_days: data.min_rental_days !== undefined && data.min_rental_days !== null ? Number(data.min_rental_days) : (data.minRentalDays !== undefined && data.minRentalDays !== null ? Number(data.minRentalDays) : 1),
  };
}

export async function fetchLiveReviewStats(listingIds: string[]): Promise<Record<string, { count: number; total: number }>> {
  if (!listingIds || listingIds.length === 0) return {};

  try {
    const statsMap: Record<string, { count: number; total: number }> = {};

    // Canonical public-safe RPC (works for anon & authenticated renters without bookings RLS gaps)
    try {
      const { data: rpcStats, error: rpcErr } = await supabase.rpc('get_listing_review_stats', {
        p_listing_ids: listingIds,
      });
      if (!rpcErr && Array.isArray(rpcStats)) {
        for (const row of rpcStats as any[]) {
          if (!row?.listing_id) continue;
          statsMap[row.listing_id] = {
            count: Number(row.review_count) || 0,
            total: Number(row.total_rating) || 0,
          };
        }
        return statsMap;
      }
    } catch {
      // Fallback below
    }

    // Fallback to public listing_review_stats view
    const { data: viewStats, error: viewErr } = await supabase
      .from('listing_review_stats')
      .select('listing_id, review_count, total_rating')
      .in('listing_id', listingIds);

    if (!viewErr && Array.isArray(viewStats)) {
      for (const row of viewStats as any[]) {
        if (!row?.listing_id) continue;
        statsMap[row.listing_id] = {
          count: Number(row.review_count) || 0,
          total: Number(row.total_rating) || 0,
        };
      }
      return statsMap;
    }

    if (viewErr) {
      console.warn('[fetchLiveReviewStats] Handled review stats query warning:', viewErr.message || viewErr);
    }
    return statsMap;
  } catch (err) {
    console.warn('[fetchLiveReviewStats] Non-fatal exception in fetchLiveReviewStats:', err);
    return {};
  }
}

async function hydratePublicListingOwners(listings: Listing[]): Promise<void> {
  if (!listings.length) return;
  const ownerIds = Array.from(
    new Set(
      listings
        .map((l) => l.owner_id)
        .filter((id): id is string => typeof id === 'string' && id.trim().length > 0)
    )
  );
  if (ownerIds.length === 0 || typeof (supabase as any)?.rpc !== 'function') return;

  try {
    const { data, error } = await supabase.rpc('get_public_listing_owners', {
      p_owner_ids: ownerIds,
    });
    if (error || !Array.isArray(data) || data.length === 0) {
      return;
    }

    const ownerMap = new Map<string, any>();
    for (const row of data) {
      if (row?.owner_id) {
        ownerMap.set(String(row.owner_id), row);
      }
    }

    for (const listing of listings) {
      const info = listing.owner_id ? ownerMap.get(listing.owner_id) : undefined;
      if (!info) continue;

      const isKycVerified = Boolean(info.kyc_verified);
      const isPaymentVerified = Boolean(info.payment_verified);

      listing.owner = {
        id: String(info.owner_id),
        fullName: info.display_name || listing.owner?.fullName || 'GoRentls Partner',
        email: listing.owner?.email ?? '',
        kycStatus: isKycVerified ? 'APPROVED' : (listing.owner?.kycStatus ?? 'PENDING'),
        trustScore: listing.owner?.trustScore,
        kycVerified: isKycVerified,
        paymentVerified: isPaymentVerified,
      };
      listing.stores = {
        id: String(info.owner_id),
        store_name: info.store_name || info.display_name || listing.stores?.store_name || 'GoRentls Partner Store',
        store_slug: info.store_slug ?? null,
        store_city: info.city || listing.city || 'Hyderabad',
        verification_status: isKycVerified ? 'verified' : 'pending',
      };
    }
  } catch (err) {
    console.warn('[listings] Non-fatal public owner hydration warning:', err);
  }
}

export async function getListings(filters: SearchFilters = {}): Promise<Listing[]> {
  const buildQuery = () => {
    const selectClause = `
      *,
      blocked_dates (
        start_date,
        end_date,
        reason
      )
    `;

    let query = supabase
      .from('listings')
      .select(selectClause)
      .eq('is_published', true)
      .neq('status', 'draft')
      .neq('status', 'archived')
      .neq('status', 'deleted')
      .neq('is_bookable', false);

    if (filters.category) {
      const cat = filters.category.toLowerCase().replace(/-/g, '_');
      if (cat === 'cars' || cat === 'car') {
        query = query.in('category', ['cars', 'car']);
      } else if (cat === 'bikes' || cat === 'bike') {
        query = query.in('category', ['bikes', 'bike']);
      } else if (cat === 'vans' || cat === 'van') {
        query = query.in('category', ['vans', 'van']);
      } else if (cat === 'tempo_travellers' || cat === 'tempo_traveller') {
        query = query.in('category', ['tempo_travellers', 'tempo_traveller']);
      } else if (cat === 'mini_buses' || cat === 'mini_bus') {
        query = query.in('category', ['mini_buses', 'mini_bus']);
      } else if (cat === 'buses' || cat === 'bus') {
        query = query.in('category', ['buses', 'bus']);
      } else {
        query = query.eq('category', filters.category);
      }
    }
    if (filters.city) {
      query = query.ilike('city', `%${filters.city}%`);
    }
    if (filters.min_price !== undefined) {
      query = query.gte('price_per_day', filters.min_price);
    }
    if (filters.max_price !== undefined) {
      query = query.lte('price_per_day', filters.max_price);
    }
    if (filters.seating_capacity !== undefined && filters.seating_capacity !== '') {
      query = query.gte('seating_capacity', Number(filters.seating_capacity));
    }
    if (filters.has_ac !== undefined && filters.has_ac !== '') {
      const isAc = String(filters.has_ac).toLowerCase() === 'true';
      if (isAc) {
        query = query.eq('has_ac', true);
      }
    }
    if (filters.driver_option) {
      query = query.in('driver_option', [filters.driver_option, 'both']);
    }
    if (filters.fuel_type) {
      query = query.eq('fuel_type', filters.fuel_type);
    }

    const rentalMode = (filters.rental_mode || filters.rentalMode)?.toString().toUpperCase();
    if (rentalMode) {
      if (rentalMode === 'SELF_DRIVE') {
        query = query.eq('offers_self_drive', true);
      } else if (rentalMode === 'WITH_DRIVER') {
        query = query.eq('offers_with_driver', true);
      }
    }

    // Sort
    let sortBy = 'created_at', ascending = false;
    if (filters.sort === 'price_asc') {
      sortBy = 'price_per_day';
      ascending = true;
    } else if (filters.sort === 'price_desc') {
      sortBy = 'price_per_day';
      ascending = false;
    } else if (filters.sort === 'newest') {
      sortBy = 'created_at';
      ascending = false;
    } else if (filters.sort === 'rating') {
      // PostgREST cannot sort by a live aggregate — fall back to newest and let live stats display correctly
      sortBy = 'created_at';
      ascending = false;
    }
    query = query.order(sortBy, { ascending });

    // Pagination
    if (filters.page !== undefined && filters.size !== undefined) {
      const from = filters.page * filters.size;
      const to = from + filters.size - 1;
      query = query.range(from, to);
    } else {
      query = query.limit(50);
    }

    return query;
  };

  try {
    const { data, error } = await buildQuery();
    if (error) throw error;

    const listings = (data || [])
      .map(mapListingResponse)
      .filter((l) => l.fleet_active_units === undefined || l.fleet_active_units > 0);

    // ── Live Review Stats & Public Verification Override ────────────────────────
    if (listings.length > 0) {
      const listingIds = listings.map(l => l.id);
      const [statsMap] = await Promise.all([
        fetchLiveReviewStats(listingIds),
        hydratePublicListingOwners(listings),
      ]);

      for (const listing of listings) {
        const live = statsMap[listing.id];
        // Always override with live data — even if there are 0 reviews,
        // set to 0 so stale seed values in the DB don't leak through.
        listing.rating_count  = live?.count  ?? 0;
        listing.total_ratings = live?.total  ?? 0;
      }
    }

    return listings;
  } catch (err: unknown) {
    console.error('[listings] getListings failed:', err);
    if (typeof window !== 'undefined') {
      throw err;
    }
    return [];
  }
}

const listingCache = new Map<string, { data: Listing; timestamp: number }>();
const CACHE_TTL = 30_000; // 30 seconds

export function invalidateListingCache(listingId?: string): void {
  if (listingId) {
    listingCache.delete(listingId);
  } else {
    listingCache.clear();
  }
}

export function invalidateAvailabilityCache(listingId?: string): void {
  if (listingId) {
    availabilityCache.delete(listingId);
  } else {
    availabilityCache.clear();
  }
}

export async function getListing(id: string): Promise<Listing | null> {
  const cached = listingCache.get(id);
  const now = Date.now();
  if (cached && now - cached.timestamp < CACHE_TTL) {
    return cached.data;
  }

  try {
    const { data, error } = await supabase
      .from('listings')
      .select('*')
      .eq('id', id)
      .single();

    if (error) throw error;

    const mapped = mapListingResponse(data);
    if (mapped && mapped.owner_id) {
      await hydratePublicListingOwners([mapped]);

      const trustRes = await supabase
        .from('trust_scores')
        .select('reputation_score')
        .eq('user_id', mapped.owner_id)
        .maybeSingle();

      const kycVerified = Boolean(mapped.owner?.kycVerified || mapped.owner?.kycStatus === 'APPROVED');
      const kycBonus = kycVerified ? 10 : 0;
      const ownerTrustScore = trustRes?.data?.reputation_score !== undefined && trustRes?.data?.reputation_score !== null
        ? Number(trustRes.data.reputation_score)
        : (85 + kycBonus);

      if (mapped.owner) {
        mapped.owner.trustScore = ownerTrustScore;
        mapped.owner.kycVerified = kycVerified;
      }
    }

    if (mapped) {
      listingCache.set(id, { data: mapped, timestamp: now });
    }
    return mapped;
  } catch (err: unknown) {
    console.error(`[listings] getListing(${id}) failed:`, err);
    return null;
  }
}

export async function getOwnerListings(): Promise<Listing[]> {
  const { data: { user } } = await supabase.auth.getUser();
  if (!user) throw new Error('Not authenticated');

  // Try REST endpoint first
  if (typeof window !== 'undefined') {
    try {
      const res = await fetch('/api/owner/listings', { cache: 'no-store' });
      if (res.ok) {
        const json = await res.json().catch(() => ({}));
        if (json.success && Array.isArray(json.listings)) {
          return json.listings.map(mapListingResponse);
        }
      }
    } catch {
      // Fallback to direct client-side query
    }
  }

  // Direct Supabase query fallback
  const { data, error } = await supabase
    .from('listings')
    .select(`
      *,
      users_public!listings_owner_id_fkey (
        id,
        full_name,
        user_type,
        kyc_status,
        profile_picture
      )
    `)
    .eq('owner_id', user.id)
    .neq('status', 'deleted')
    .order('created_at', { ascending: false });

  if (error) throw error;

  const listings = (data || []).map(mapListingResponse);
  const listingIds = listings.map(l => l.id);

  if (listingIds.length > 0) {
    try {
      const todayStr = getTodayIST();
      const { data: bookings } = await supabase
        .from('bookings')
        .select('listing_id, start_date, end_date, status, booking_status')
        .in('listing_id', listingIds);

      const futureMap: Record<string, boolean> = {};
      const nextDateMap: Record<string, string> = {};
      const TERMINAL = ['CANCELLED', 'REJECTED', 'COMPLETED'];
      const IN_FLIGHT = ['IN_USE', 'IN_PROGRESS', 'DISPUTED', 'RETURNED'];

      for (const b of bookings || []) {
        const status = (b.status || '').toUpperCase();
        const bStatus = (b.booking_status || '').toUpperCase();
        if (TERMINAL.includes(status) || TERMINAL.includes(bStatus)) continue;

        const isFuture = b.end_date && b.end_date >= todayStr;
        const inFlight = IN_FLIGHT.includes(status) || IN_FLIGHT.includes(bStatus);
        if (isFuture || inFlight) {
          futureMap[b.listing_id] = true;
        }
        if (b.start_date && b.start_date >= todayStr) {
          if (!nextDateMap[b.listing_id] || b.start_date < nextDateMap[b.listing_id]) {
            nextDateMap[b.listing_id] = b.start_date;
          }
        }
      }

      for (const l of listings) {
        l.has_future_bookings = Boolean(futureMap[l.id]);
        l.next_booking_date = nextDateMap[l.id] || null;
      }
    } catch {
      // Non-blocking enrichment
    }
  }

  return listings;
}

export async function getListingsByOwner(ownerId: string): Promise<Listing[]> {
  try {
    const { data, error } = await supabase
      .from('listings')
      .select('*')
      .eq('owner_id', ownerId)
      .eq('is_published', true)
      .neq('status', 'draft')
      .neq('status', 'archived')
      .neq('status', 'deleted')
      .neq('is_bookable', false);

    if (error) throw error;
    const listings = (data || []).map(mapListingResponse);
    await hydratePublicListingOwners(listings);
    return listings;
  } catch (err: unknown) {
    console.error('[listings] getListingsByOwner failed:', err);
    return [];
  }
}

export async function createListing(
  listing: Omit<Listing, 'id' | 'created_at' | 'average_rating' | 'total_reviews' | 'total_views'>
): Promise<Listing> {
  const { data: { user } } = await supabase.auth.getUser();
  if (!user) throw new Error('Not authenticated');

  const isCar = ['car', 'cars'].includes((listing.category || '').toLowerCase());

  const payload: Record<string, unknown> = {
    owner_id: user.id,
    title: listing.title,
    description: listing.description,
    category: listing.category,
    type: listing.subcategory ?? 'General',
    specifications: listing.specifications || null,
    price_per_day: listing.price_per_day,
    security_deposit: listing.security_deposit,
    is_available: listing.is_available ?? true,
    is_published: listing.is_published ?? false,
    status: listing.is_published ? 'active' : 'draft',
    is_bookable: true,
    location: listing.location,
    city: listing.city,
    state: listing.state,
    map_url: listing.map_url ?? null,
    latitude: listing.latitude ?? null,
    longitude: listing.longitude ?? null,
    formatted_address: listing.formatted_address ?? null,
    place_id: listing.place_id ?? null,
    locality: listing.locality ?? null,
    postal_code: listing.postal_code ?? null,
    landmark: listing.landmark ?? null,
    address_source: listing.address_source ?? 'manual',
    is_address_verified: listing.is_address_verified === true,
    address_verified_at: listing.is_address_verified ? new Date().toISOString() : null,
    images: listing.images || listing.listing_images?.map(i => i.image_url) || [],
  };

  if (isCar) {
    const offersSD = listing.offers_self_drive !== undefined ? Boolean(listing.offers_self_drive) : Boolean(listing.offersSelfDrive);
    const offersWD = listing.offers_with_driver !== undefined ? Boolean(listing.offers_with_driver) : Boolean(listing.offersWithDriver);
    payload.offers_self_drive = offersSD;
    payload.offers_with_driver = offersWD;
    payload.self_drive_price_per_day = offersSD ? (listing.self_drive_price_per_day ?? listing.selfDrivePricePerDay ?? null) : null;
    payload.with_driver_price_per_day = offersWD ? (listing.with_driver_price_per_day ?? listing.withDriverPricePerDay ?? null) : null;
    payload.driver_notes = listing.driver_notes ?? listing.driverNotes ?? null;
  }

  const { data, error } = await supabase
    .from('listings')
    .insert(payload)
    .select(`
      *,
      users_public!listings_owner_id_fkey (
        id,
        full_name,
        user_type,
        kyc_status,
        profile_picture
      )
    `)
    .single();

  if (error) throw error;
  return mapListingResponse(data);
}

export async function toggleListingAvailability(
  listingId: string,
  isAvailable: boolean
): Promise<Listing> {
  const { data, error } = await supabase
    .from('listings')
    .update({ is_available: isAvailable })
    .eq('id', listingId)
    .select(`
      *,
      users_public!listings_owner_id_fkey (
        id,
        full_name,
        user_type,
        kyc_status,
        profile_picture
      )
    `)
    .single();

  if (error) throw error;
  invalidateListingCache(listingId);
  return mapListingResponse(data);
}

export async function publishListing(listingId: string): Promise<Listing> {
  const baseUrl = typeof window !== 'undefined' ? '' : (process.env.NEXT_PUBLIC_SITE_URL || 'http://localhost:3000');
  const res = await fetch(`${baseUrl}/api/owner/listings/${listingId}/publish`, {
    method: 'PATCH',
    headers: { 'Content-Type': 'application/json' },
  });
  const data = await res.json().catch(() => ({}));
  if (!res.ok || !data.success) {
    throw new Error(data.error || data.reason || data.message || 'Failed to publish listing');
  }
  invalidateListingCache(listingId);
  return data.listing;
}

export async function updateListing(
  listingId: string,
  data: Partial<Listing>
): Promise<Listing> {
  const payload: Record<string, unknown> = {};
  if (data.title !== undefined) payload.title = data.title;
  if (data.description !== undefined) payload.description = data.description;
  if (data.category !== undefined) payload.category = data.category;
  if (data.subcategory !== undefined) payload.type = data.subcategory;
  if (data.price_per_day !== undefined) payload.price_per_day = data.price_per_day;
  if (data.security_deposit !== undefined) payload.security_deposit = data.security_deposit;
  if (data.offers_self_drive !== undefined) payload.offers_self_drive = data.offers_self_drive;
  else if (data.offersSelfDrive !== undefined) payload.offers_self_drive = data.offersSelfDrive;
  if (data.offers_with_driver !== undefined) payload.offers_with_driver = data.offers_with_driver;
  else if (data.offersWithDriver !== undefined) payload.offers_with_driver = data.offersWithDriver;
  if (data.self_drive_price_per_day !== undefined) payload.self_drive_price_per_day = data.self_drive_price_per_day;
  else if (data.selfDrivePricePerDay !== undefined) payload.self_drive_price_per_day = data.selfDrivePricePerDay;
  if (data.with_driver_price_per_day !== undefined) payload.with_driver_price_per_day = data.with_driver_price_per_day;
  else if (data.withDriverPricePerDay !== undefined) payload.with_driver_price_per_day = data.withDriverPricePerDay;
  if (data.driver_notes !== undefined) payload.driver_notes = data.driver_notes;
  else if (data.driverNotes !== undefined) payload.driver_notes = data.driverNotes;
  if (data.is_available !== undefined) payload.is_available = data.is_available;
  if (data.is_published !== undefined) payload.is_published = data.is_published;
  if (data.location !== undefined) payload.location = data.location;
  if (data.city !== undefined) payload.city = data.city;
  if (data.state !== undefined) payload.state = data.state;
  if (data.map_url !== undefined) payload.map_url = data.map_url;
  if (data.latitude !== undefined) payload.latitude = data.latitude;
  if (data.longitude !== undefined) payload.longitude = data.longitude;
  if (data.formatted_address !== undefined) payload.formatted_address = data.formatted_address;
  if (data.place_id !== undefined) payload.place_id = data.place_id;
  if (data.locality !== undefined) payload.locality = data.locality;
  if (data.postal_code !== undefined) payload.postal_code = data.postal_code;
  if (data.landmark !== undefined) payload.landmark = data.landmark;
  if (data.address_source !== undefined) payload.address_source = data.address_source;
  if (data.is_address_verified !== undefined) {
    payload.is_address_verified = data.is_address_verified;
    if (data.is_address_verified) {
      payload.address_verified_at = new Date().toISOString();
    }
  }
  if (data.images !== undefined) {
    payload.images = data.images;
  } else if (data.listing_images !== undefined) {
    payload.images = data.listing_images.map(i => i.image_url);
  }

  const { data: updated, error } = await supabase
    .from('listings')
    .update(payload)
    .eq('id', listingId)
    .select(`
      *,
      users_public!listings_owner_id_fkey (
        id,
        full_name,
        user_type,
        kyc_status,
        profile_picture
      )
    `)
    .single();

  if (error) throw error;
  invalidateListingCache(listingId);
  return mapListingResponse(updated);
}

export async function archiveListing(listingId: string): Promise<{ success: boolean; status: string; is_bookable: boolean }> {
  if (typeof window !== 'undefined') {
    const res = await fetch(`/api/owner/listings/${listingId}/archive`, {
      method: 'PATCH',
    });
    const json = await res.json().catch(() => ({}));
    if (!res.ok) {
      throw new Error(json.message || 'Failed to archive listing');
    }
    invalidateListingCache(listingId);
    return json;
  }

  const { error } = await supabase
    .from('listings')
    .update({
      status: 'archived',
      is_bookable: false,
      archived_at: new Date().toISOString(),
      updated_at: new Date().toISOString(),
    })
    .eq('id', listingId);

  if (error) throw error;
  invalidateListingCache(listingId);
  return { success: true, status: 'archived', is_bookable: false };
}

export async function restoreListing(listingId: string): Promise<{ success: boolean; status: string; is_bookable: boolean }> {
  if (typeof window !== 'undefined') {
    const res = await fetch(`/api/owner/listings/${listingId}/restore`, {
      method: 'PATCH',
    });
    const json = await res.json().catch(() => ({}));
    if (!res.ok) {
      throw new Error(json.message || 'Failed to restore listing');
    }
    invalidateListingCache(listingId);
    return json;
  }

  const { error } = await supabase
    .from('listings')
    .update({
      status: 'active',
      is_bookable: true,
      archived_at: null,
      updated_at: new Date().toISOString(),
    })
    .eq('id', listingId);

  if (error) throw error;
  invalidateListingCache(listingId);
  return { success: true, status: 'active', is_bookable: true };
}

export async function deleteListing(listingId: string): Promise<void> {
  if (typeof window !== 'undefined') {
    const res = await fetch(`/api/owner/listings/${listingId}`, {
      method: 'DELETE',
    });
    const json = await res.json().catch(() => ({}));
    if (!res.ok) {
      const err = new Error(json.message || 'Failed to delete listing');
      (err as any).code = json.code || (res.status === 409 ? 'LISTING_HAS_FUTURE_BOOKINGS' : 'DELETE_FAILED');
      throw err;
    }
    invalidateListingCache(listingId);
    return;
  }

  // Fallback direct supabase query
  try {
    const { data: hasFuture } = await supabase.rpc('listing_has_future_bookings', { p_listing_id: listingId });
    if (hasFuture) {
      const err = new Error('This item has upcoming bookings. Turn off new bookings instead.');
      (err as any).code = 'LISTING_HAS_FUTURE_BOOKINGS';
      throw err;
    }
  } catch (rpcErr: any) {
    if (rpcErr?.code === 'LISTING_HAS_FUTURE_BOOKINGS') throw rpcErr;
  }

  const { error } = await supabase
    .from('listings')
    .update({
      is_published: false,
      is_available: false,
      is_bookable: false,
      status: 'deleted',
      deleted_at: new Date().toISOString(),
      updated_at: new Date().toISOString(),
    })
    .eq('id', listingId);

  if (error) throw error;
  invalidateListingCache(listingId);
}

export async function getMyListings(page = 0, size = 10) {
  const { data: { user } } = await supabase.auth.getUser();
  if (!user) throw new Error('Not authenticated');

  const from = page * size;
  const to = from + size - 1;

  const { data, count, error } = await supabase
    .from('listings')
    .select(`
      *,
      users_public!listings_owner_id_fkey (
        id,
        full_name,
        user_type,
        kyc_status,
        profile_picture
      )
    `, { count: 'exact' })
    .eq('owner_id', user.id)
    .neq('status', 'deleted')
    .order('created_at', { ascending: false })
    .range(from, to);

  if (error) throw error;

  return {
    content: (data || []).map(mapListingResponse),
    totalPages: Math.ceil((count || 0) / size),
    totalElements: count || 0,
    number: page,
    size: size,
  };
}

const availabilityCache = new Map<string, { data: { blockedRanges: any[] }; timestamp: number }>();

export async function getAvailability(listingId: string): Promise<{ blockedRanges: { startDate: string; endDate: string; reason: 'BOOKING' | 'MANUAL' }[] }> {
  const cached = availabilityCache.get(listingId);
  const now = Date.now();
  if (cached && now - cached.timestamp < CACHE_TTL) {
    return cached.data;
  }

  try {
    const todayIST = new Intl.DateTimeFormat('en-CA', { timeZone: 'Asia/Kolkata' }).format(new Date());

    // Prefer canonical get_listing_unavailable_ranges RPC when available
    try {
      const horizonDate = new Date(Date.now() + 365 * 86_400_000);
      const toDateIST = new Intl.DateTimeFormat('en-CA', { timeZone: 'Asia/Kolkata' }).format(horizonDate);
      const { data: rpcRanges, error: rpcErr } = await supabase.rpc('get_listing_unavailable_ranges', {
        p_listing_id: listingId,
        p_from_date: todayIST,
        p_to_date: toDateIST,
      });
      if (!rpcErr && Array.isArray(rpcRanges)) {
        const mapped = rpcRanges.map((r: any) => ({
          startDate: String(r.start_date),
          endDate: String(r.end_date),
          reason: r.reason === 'BOOKED' ? ('BOOKING' as const) : ('MANUAL' as const),
        }));
        const result = { blockedRanges: mapped };
        availabilityCache.set(listingId, { data: result, timestamp: now });
        return result;
      }
    } catch {
      // Fallback to direct table queries below
    }

    const [blockedResult, bookingsResult] = await Promise.all([
      supabase
        .from('blocked_dates')
        .select('start_date, end_date, reason')
        .eq('listing_id', listingId)
        .gte('end_date', todayIST),
      supabase
        .from('bookings')
        .select('start_date, end_date')
        .eq('listing_id', listingId)
        .or('status.in.(CONFIRMED,IN_PROGRESS,IN_USE,RETURNED),booking_status.in.(CONFIRMED,IN_PROGRESS,IN_USE,RETURNED)')
        .gte('end_date', todayIST)
    ]);

    if (blockedResult.error) throw blockedResult.error;
    if (bookingsResult.error) throw bookingsResult.error;

    const blockedRanges = [
      ...(blockedResult.data || []).map(r => ({
        startDate: r.start_date,
        endDate: r.end_date,
        reason: r.reason === 'BOOKING' ? ('BOOKING' as const) : ('MANUAL' as const)
      })),
      ...(bookingsResult.data || []).map(r => ({
        startDate: r.start_date,
        endDate: r.end_date,
        reason: 'BOOKING' as const
      }))
    ];

    const result = { blockedRanges };
    availabilityCache.set(listingId, { data: result, timestamp: now });
    return result;
  } catch (err: unknown) {
    console.error(`[listings] getAvailability(${listingId}) failed:`, err);
    return { blockedRanges: [] };
  }
}

export const getAllListings = getListings;
export type ListingSearchParams = SearchFilters;

export async function updateListingImages(listingId: string, imageUrls: string[]): Promise<Listing> {
  const { data, error } = await supabase
    .from('listings')
    .update({ images: imageUrls })
    .eq('id', listingId)
    .select(`
      *,
      users_public!listings_owner_id_fkey (
        id,
        full_name,
        user_type,
        kyc_status,
        profile_picture
      )
    `)
    .single();

  if (error) throw error;
  invalidateListingCache(listingId);
  return mapListingResponse(data);
}

// eslint-disable-next-line @typescript-eslint/no-unused-vars
export async function uploadListingImages(_listingId: string, _files: File[]): Promise<void> {
  console.warn('Use direct Supabase upload instead of uploadListingImages');
}

// eslint-disable-next-line @typescript-eslint/no-unused-vars
export async function deleteListingImage(_listingId: string, _imageId: string): Promise<void> {
  console.warn('Handle deletion via updateListingImages');
}

// eslint-disable-next-line @typescript-eslint/no-unused-vars
export async function setPrimaryImage(_listingId: string, _imageId: string): Promise<void> {
  console.warn('Handle primary image via order in updateListingImages');
}
