/**
 * src/types/location.ts
 * Strict TypeScript contracts for GoRentls Geolocation, Reverse Geocoding & Persistence.
 */

import type { AddressSource, AddressTrustLevel } from './index';

export type LocationConfidence = 'high' | 'medium' | 'low';
export type ResolutionType = 'exact' | 'approximate' | 'postal_only' | 'coords_only';

export type BrowserLocationResult =
  | { ok: true; lat: number; lng: number; accuracyMeters: number | null; requestId: string }
  | {
      ok: false;
      errorCode:
        | 'PERMISSION_DENIED'
        | 'POSITION_UNAVAILABLE'
        | 'TIMEOUT'
        | 'UNSUPPORTED'
        | 'INSECURE_CONTEXT'
        | 'UNKNOWN';
      message: string;
      requestId: string;
    };

export interface ReverseGeocodeRequest {
  lat: number;
  lng: number;
  accuracyMeters?: number | null;
  source: AddressSource;
  locale?: string;
  requestId?: string;
}

export interface NormalizedLocationData {
  formattedAddress: string;
  locality: string;
  city: string;
  state: string;
  postalCode: string;
  country: string;
  lat: number;
  lng: number;
  accuracyMeters: number | null;
  provider: 'google' | 'mapbox' | 'nominatim' | 'internal_fallback';
  confidence: LocationConfidence;
  resolutionType: ResolutionType;
  placeId?: string;
}

export interface ReverseGeocodeResponse {
  success: boolean;
  data?: NormalizedLocationData;
  error?: {
    code: 'INVALID_COORDINATES' | 'RATE_LIMITED' | 'PROVIDER_FAILED' | 'TIMEOUT' | 'UNKNOWN';
    message: string;
  };
  requestId: string;
  cacheHit?: boolean;
}

export interface VersionedLocationCache {
  schemaVersion: number;
  savedAt: string;
  expiresAt: string;
  source: AddressSource;
  confidence: LocationConfidence;
  resolutionType: ResolutionType;
  location: {
    formattedAddress: string;
    locality: string;
    city: string;
    state: string;
    postalCode: string;
    country: string;
    lat: number;
    lng: number;
    placeId?: string;
  };
}

export type LocationUiState =
  | 'idle'
  | 'checking_permission'
  | 'permission_promptable'
  | 'requesting_browser_permission'
  | 'requesting_browser_location'
  | 'resolving_address'
  | 'permission_blocked'
  | 'position_unavailable'
  | 'timeout'
  | 'coords_received'
  | 'reverse_geocoding'
  | 'resolved_high_confidence'
  | 'resolved_medium_confidence'
  | 'resolved_low_confidence'
  | 'manual_mode'
  | 'saving'
  | 'saved'
  | 'failed';
