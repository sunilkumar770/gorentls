import { NextResponse } from 'next/server';
import { checkRateLimit } from '@/utils/rateLimiter';
import type { ReverseGeocodeRequest, ReverseGeocodeResponse, NormalizedLocationData, LocationConfidence, ResolutionType } from '@/types/location';

export const dynamic = 'force-dynamic';

// Low-latency in-memory cache for positive geocoding responses (TTL: 14 days)
interface CacheEntry {
  data: NormalizedLocationData;
  expiresAt: number;
}
const serverGeocodeCache = new Map<string, CacheEntry>();
const CACHE_TTL_MS = 14 * 24 * 60 * 60 * 1000;

function getCacheKey(lat: number, lng: number, locale = 'en-IN'): string {
  const roundedLat = lat.toFixed(5);
  const roundedLng = lng.toFixed(5);
  return `reverse_geocode:v1:${roundedLat}:${roundedLng}:${locale}`;
}

function calculateConfidence(accuracyMeters: number | null, locality: string, city: string, postalCode: string): {
  confidence: LocationConfidence;
  resolutionType: ResolutionType;
} {
  const hasCompleteDetails = Boolean(locality && city && postalCode);
  const hasBasicDetails = Boolean(city);

  if (accuracyMeters !== null && accuracyMeters <= 100 && hasCompleteDetails) {
    return { confidence: 'high', resolutionType: 'exact' };
  }

  if (hasCompleteDetails || (accuracyMeters !== null && accuracyMeters <= 500 && hasBasicDetails)) {
    return { confidence: 'medium', resolutionType: 'approximate' };
  }

  if (postalCode && !locality && !city) {
    return { confidence: 'low', resolutionType: 'postal_only' };
  }

  return { confidence: 'low', resolutionType: 'coords_only' };
}

export async function POST(req: Request) {
  const startTime = Date.now();
  const requestId = crypto.randomUUID();

  try {
    const clientIp = req.headers.get('x-forwarded-for')?.split(',')[0].trim() || '127.0.0.1';
    const rateLimit = await checkRateLimit(clientIp, undefined, '/api/location/reverse-geocode');
    if (rateLimit.isBlocked) {
      return NextResponse.json(
        {
          success: false,
          error: {
            code: 'RATE_LIMITED',
            message: `Too many location requests. Please wait ${rateLimit.retryAfterSeconds}s.`,
          },
          requestId,
        } satisfies ReverseGeocodeResponse,
        { status: 429, headers: { 'Retry-After': String(rateLimit.retryAfterSeconds) } }
      );
    }

    const body: ReverseGeocodeRequest = await req.json();
    const { lat, lng, accuracyMeters = null, source = 'geolocation', locale = 'en-IN' } = body;

    // Validate Coordinates
    if (
      typeof lat !== 'number' ||
      typeof lng !== 'number' ||
      isNaN(lat) ||
      isNaN(lng) ||
      lat < -90 ||
      lat > 90 ||
      lng < -180 ||
      lng > 180
    ) {
      return NextResponse.json(
        {
          success: false,
          error: {
            code: 'INVALID_COORDINATES',
            message: 'Invalid latitude or longitude coordinates supplied.',
          },
          requestId,
        } satisfies ReverseGeocodeResponse,
        { status: 400 }
      );
    }

    // 1. Check Server-side Cache
    const cacheKey = getCacheKey(lat, lng, locale);
    const cached = serverGeocodeCache.get(cacheKey);
    if (cached && cached.expiresAt > Date.now()) {
      const responseData: NormalizedLocationData = {
        ...cached.data,
        accuracyMeters: accuracyMeters !== undefined ? accuracyMeters : cached.data.accuracyMeters,
      };

      return NextResponse.json({
        success: true,
        data: responseData,
        requestId,
        cacheHit: true,
      } satisfies ReverseGeocodeResponse);
    }

    let resolvedData: NormalizedLocationData | null = null;
    const apiKey = process.env.GOOGLE_MAPS_SERVER_API_KEY || process.env.NEXT_PUBLIC_GOOGLE_MAPS_API_KEY;

    // 2. Primary Provider: Google Maps Geocoding API + Places API (New) in Parallel
    let googleStatus = 'NOT_ATTEMPTED';
    let placesStatus = 'NOT_ATTEMPTED';
    let fallbackReason = '';

    if (apiKey) {
      try {
        const resultTypeFilter = 'result_type=street_address|sublocality|postal_code|route';
        const googleUrl = `https://maps.googleapis.com/maps/api/geocode/json?latlng=${lat},${lng}&language=${locale}&${resultTypeFilter}&key=${apiKey}`;
        
        // Google Places API (New) POST searchNearby URL & Headers
        const placesNewUrl = `https://places.googleapis.com/v1/places:searchNearby`;
        const placesNewBody = {
          locationRestriction: {
            circle: {
              center: { latitude: lat, longitude: lng },
              radius: 150.0,
            },
          },
          includedTypes: ['establishment', 'point_of_interest', 'transit_station'],
          maxResultCount: 5,
        };

        // PARALLEL EXECUTION: Geocoding API + Places API (New)
        const [geocodeRes, placesRes] = await Promise.allSettled([
          fetch(googleUrl, { signal: AbortSignal.timeout(4000) }).then((r) => r.json()),
          fetch(placesNewUrl, {
            method: 'POST',
            headers: {
              'Content-Type': 'application/json',
              'X-Goog-Api-Key': apiKey,
              'X-Goog-FieldMask': 'places.displayName,places.types',
            },
            body: JSON.stringify(placesNewBody),
            signal: AbortSignal.timeout(3000),
          }).then((r) => r.json()),
        ]);

        const googleJson = geocodeRes.status === 'fulfilled' ? geocodeRes.value : null;
        let placesJson = placesRes.status === 'fulfilled' ? placesRes.value : null;

        googleStatus = googleJson?.status || (geocodeRes.status === 'rejected' ? 'FETCH_ERROR' : 'UNKNOWN');
        placesStatus = placesJson?.places ? 'OK' : placesJson?.error?.status || placesJson?.status || 'NO_RESULTS';

        // Legacy Places Nearby Search Fallback if Places API (New) was not returned
        if (!placesJson?.places && (!placesJson || placesJson.error || placesJson.status === 'REQUEST_DENIED')) {
          try {
            const legacyUrl = `https://maps.googleapis.com/maps/api/place/nearbysearch/json?location=${lat},${lng}&radius=150&type=establishment|point_of_interest|transit_station&key=${apiKey}`;
            const legacyRes = await fetch(legacyUrl, { signal: AbortSignal.timeout(2000) }).then((r) => r.json());
            if (legacyRes.status === 'OK' && legacyRes.results) {
              placesJson = { places: legacyRes.results.map((p: any) => ({ displayName: { text: p.name }, types: p.types })) };
              placesStatus = 'OK_LEGACY';
            }
          } catch {
            // Ignore secondary fallback errors
          }
        }

        if (googleJson && googleJson.status === 'OK' && googleJson.results && googleJson.results.length > 0) {
          // Select best result preferring precise ROOFTOP or RANGE_INTERPOLATED matches
          const bestResult = googleJson.results.find((r: any) =>
            r.geometry?.location_type === 'ROOFTOP' || r.geometry?.location_type === 'RANGE_INTERPOLATED'
          ) || googleJson.results[0];

          let locality = '';
          let city = '';
          let state = '';
          let postalCode = '';
          let country = 'India';

          // Extract components across all candidate results to aggregate missing postalCode/locality
          for (const place of googleJson.results) {
            for (const comp of place.address_components || []) {
              if ((comp.types.includes('sublocality') || comp.types.includes('sublocality_level_1')) && !locality) {
                locality = comp.long_name;
              } else if (comp.types.includes('neighborhood') && !locality) {
                locality = comp.long_name;
              } else if (comp.types.includes('locality') && !city) {
                city = comp.long_name;
                if (!locality) locality = comp.long_name;
              } else if (comp.types.includes('administrative_area_level_2') && !city) {
                city = comp.long_name;
              } else if (comp.types.includes('administrative_area_level_1') && !state) {
                state = comp.long_name;
              } else if (comp.types.includes('postal_code') && !postalCode) {
                postalCode = comp.long_name.replace(/\D/g, '').slice(0, 6);
              } else if (comp.types.includes('country') && !country) {
                country = comp.long_name;
              }
            }
          }

          // Extract Prominent Landmark from Places API (New or Legacy)
          let landmark = '';
          const placesList = placesJson?.places || placesJson?.results || [];
          if (placesList.length > 0) {
            const validLandmark = placesList.find((p: any) => {
              const name = p.displayName?.text || p.name;
              const types = p.types || [];
              return name && !types.includes('locality') && !types.includes('political');
            });
            const name = validLandmark?.displayName?.text || validLandmark?.name;
            if (name) {
              landmark = name;
              if (!locality) locality = name;
            }
          }

          const { confidence, resolutionType } = calculateConfidence(accuracyMeters, locality, city, postalCode);
          let formattedAddress = bestResult.formatted_address || `${lat.toFixed(6)}, ${lng.toFixed(6)}`;

          if (landmark && !formattedAddress.toLowerCase().includes(landmark.toLowerCase())) {
            formattedAddress = `Near ${landmark}, ${formattedAddress}`;
          }

          resolvedData = {
            formattedAddress,
            locality,
            city,
            state,
            postalCode,
            country,
            lat: Number(lat.toFixed(7)),
            lng: Number(lng.toFixed(7)),
            accuracyMeters,
            provider: 'google',
            confidence,
            resolutionType,
            placeId: bestResult.place_id,
          };
        } else {
          fallbackReason = googleJson?.error_message || googleJson?.status || 'GOOGLE_NOT_OK';
          console.warn(`[reverse-geocode] Google API non-OK response for req ${requestId}: status=${googleJson?.status}, error=${googleJson?.error_message || 'none'}`);
        }
      } catch (googleErr) {
        fallbackReason = 'EXCEPTIONAL_ERROR';
        console.warn(`[reverse-geocode] Google API error for req ${requestId}:`, googleErr);
      }
    }

    // 3. Secondary Provider Fallback: OpenStreetMap Nominatim
    if (!resolvedData) {
      try {
        const nominatimUrl = `https://nominatim.openstreetmap.org/reverse?format=jsonv2&lat=${lat}&lon=${lng}`;
        const osmRes = await fetch(nominatimUrl, {
          headers: {
            'Accept-Language': `${locale},en;q=0.8`,
            'User-Agent': 'GoRentls-Backend-LocationGateway/1.0',
          },
          signal: AbortSignal.timeout(3500),
        });

        if (osmRes.ok) {
          const osmJson = await osmRes.json().catch(() => ({}));
          const addr = osmJson.address || {};
          const locality = addr.suburb || addr.neighbourhood || addr.residential || addr.road || '';
          const city = addr.city || addr.town || addr.village || addr.county || '';
          const state = addr.state || '';
          const postalCode = (addr.postcode || '').replace(/\D/g, '').slice(0, 6);
          const country = addr.country || 'India';

          const { confidence, resolutionType } = calculateConfidence(accuracyMeters, locality, city, postalCode);

          resolvedData = {
            formattedAddress: osmJson.display_name || `${lat.toFixed(6)}, ${lng.toFixed(6)}`,
            locality,
            city,
            state,
            postalCode,
            country,
            lat: Number(lat.toFixed(7)),
            lng: Number(lng.toFixed(7)),
            accuracyMeters,
            provider: 'nominatim',
            confidence,
            resolutionType,
            placeId: String(osmJson.place_id || ''),
          };
        }
      } catch (osmErr) {
        console.warn(`[reverse-geocode] Nominatim fallback error for req ${requestId}:`, osmErr);
      }
    }

    // 4. Controlled Offline Coordinate Fallback
    if (!resolvedData) {
      resolvedData = {
        formattedAddress: `GPS Location (${lat.toFixed(5)}, ${lng.toFixed(5)})`,
        locality: '',
        city: '',
        state: '',
        postalCode: '',
        country: 'India',
        lat: Number(lat.toFixed(7)),
        lng: Number(lng.toFixed(7)),
        accuracyMeters,
        provider: 'internal_fallback',
        confidence: 'low',
        resolutionType: 'coords_only',
      };
    }

    // Save to Cache
    serverGeocodeCache.set(cacheKey, {
      data: resolvedData,
      expiresAt: Date.now() + CACHE_TTL_MS,
    });

    const durationMs = Date.now() - startTime;
    console.log(`[reverse-geocode] Success [${requestId}] provider=${resolvedData.provider} conf=${resolvedData.confidence} in ${durationMs}ms`);

    return NextResponse.json({
      success: true,
      data: resolvedData,
      requestId,
      cacheHit: false,
    } satisfies ReverseGeocodeResponse);
  } catch (err: any) {
    console.error(`[reverse-geocode] Fatal error [${requestId}]:`, err);
    return NextResponse.json(
      {
        success: false,
        error: {
          code: 'UNKNOWN',
          message: 'Failed to reverse geocode location coordinates.',
        },
        requestId,
      } satisfies ReverseGeocodeResponse,
      { status: 500 }
    );
  }
}
