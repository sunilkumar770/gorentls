/**
 * src/lib/reverseGeocode.ts
 * Unified, multi-provider reverse geocoding service for GoRentls.
 * Supports Google Maps Geocoding API with OpenStreetMap Nominatim fallback.
 */

import type { VerifiedBaseLocation, AddressSource, AddressTrustLevel } from '@/types';

export interface GeolocationCoordinates {
  latitude: number;
  longitude: number;
  accuracy?: number | null;
}

export interface GeocodingResult {
  formattedAddress: string;
  locality: string;
  city: string;
  state: string;
  postalCode: string;
  country: string;
  placeId: string;
  lat: number;
  lng: number;
  accuracyMeters: number | null;
  source: AddressSource;
  trustLevel: AddressTrustLevel;
}

export interface GeolocationErrorState {
  code: number;
  message: string;
  isPermissionDenied: boolean;
  isPositionUnavailable: boolean;
  isTimeout: boolean;
  isInsecureContext: boolean;
}

/**
 * Parses Google Maps Geocoder result into normalized GoRentls address fields.
 */
export function parseGooglePlaceComponents(components: google.maps.GeocoderAddressComponent[]) {
  let pickedCity = '';
  let pickedState = '';
  let pickedLocality = '';
  let pickedPincode = '';
  let pickedCountry = 'India';

  for (const comp of components) {
    if (comp.types.includes('sublocality') || comp.types.includes('sublocality_level_1')) {
      pickedLocality = comp.long_name;
    } else if (comp.types.includes('neighborhood') && !pickedLocality) {
      pickedLocality = comp.long_name;
    } else if (comp.types.includes('locality')) {
      pickedCity = comp.long_name;
      if (!pickedLocality) pickedLocality = comp.long_name;
    } else if (comp.types.includes('administrative_area_level_2') && !pickedCity) {
      pickedCity = comp.long_name;
    } else if (comp.types.includes('administrative_area_level_1')) {
      pickedState = comp.long_name;
    } else if (comp.types.includes('postal_code')) {
      pickedPincode = comp.long_name.replace(/\D/g, '').slice(0, 6);
    } else if (comp.types.includes('country')) {
      pickedCountry = comp.long_name;
    }
  }

  return {
    locality: pickedLocality,
    city: pickedCity,
    state: pickedState,
    postalCode: pickedPincode,
    country: pickedCountry,
  };
}

/**
 * Reverse geocodes coordinates via Google Maps API (client-side or server-side)
 * with graceful OpenStreetMap / GPS fallback.
 */
export async function reverseGeocodeCoordinates(
  lat: number,
  lng: number,
  source: AddressSource = 'geolocation',
  accuracy?: number | null
): Promise<GeocodingResult> {
  const trustLevel: AddressTrustLevel = (accuracy && accuracy <= 100) ? 'HIGH_TRUST' : 'MODERATE_TRUST';

  // 1. Client-Side Google Maps Geocoder if loaded in browser
  if (typeof window !== 'undefined' && window.google?.maps?.Geocoder) {
    try {
      const geocoder = new window.google.maps.Geocoder();
      const response = await geocoder.geocode({ location: { lat, lng } });

      if (response.results && response.results.length > 0) {
        const place = response.results[0];
        const parsed = parseGooglePlaceComponents(place.address_components);

        return {
          formattedAddress: place.formatted_address || `${lat.toFixed(6)}, ${lng.toFixed(6)}`,
          locality: parsed.locality,
          city: parsed.city,
          state: parsed.state,
          postalCode: parsed.postalCode,
          country: parsed.country,
          placeId: place.place_id || '',
          lat: Number(lat.toFixed(7)),
          lng: Number(lng.toFixed(7)),
          accuracyMeters: accuracy || null,
          source,
          trustLevel,
        };
      }
    } catch (err) {
      console.warn('[reverseGeocode] Client Google Geocoder failed, trying HTTP fallback:', err);
    }
  }

  // 2. OpenStreetMap / Nominatim Fallback (Free & Open Reverse Geocoding)
  try {
    const nominatimUrl = `https://nominatim.openstreetmap.org/reverse?format=jsonv2&lat=${lat}&lon=${lng}`;
    const res = await fetch(nominatimUrl, {
      headers: {
        'Accept-Language': 'en-IN,en;q=0.9',
        'User-Agent': 'GoRentls-LocationDetector/1.0',
      },
      signal: AbortSignal.timeout(4000),
    });

    if (res.ok) {
      const data = await res.json();
      const addr = data.address || {};

      return {
        formattedAddress: data.display_name || `${lat.toFixed(6)}, ${lng.toFixed(6)}`,
        locality: addr.suburb || addr.neighbourhood || addr.residential || addr.road || '',
        city: addr.city || addr.town || addr.village || addr.county || '',
        state: addr.state || '',
        postalCode: (addr.postcode || '').replace(/\D/g, '').slice(0, 6),
        country: addr.country || 'India',
        placeId: String(data.place_id || ''),
        lat: Number(lat.toFixed(7)),
        lng: Number(lng.toFixed(7)),
        accuracyMeters: accuracy || null,
        source,
        trustLevel,
      };
    }
  } catch (osmErr) {
    console.warn('[reverseGeocode] Nominatim fallback failed:', osmErr);
  }

  // 3. Resilient Offline GPS Coordinate Object
  return {
    formattedAddress: `GPS Location (${lat.toFixed(5)}, ${lng.toFixed(5)})`,
    locality: '',
    city: '',
    state: '',
    postalCode: '',
    country: 'India',
    placeId: '',
    lat: Number(lat.toFixed(7)),
    lng: Number(lng.toFixed(7)),
    accuracyMeters: accuracy || null,
    source,
    trustLevel,
  };
}
