/**
 * src/lib/locationCache.ts
 * Versioned, TTL-governed client cache for GoRentls delivery locations.
 */

import type { VersionedLocationCache, LocationConfidence, ResolutionType } from '@/types/location';
import type { AddressSource } from '@/types';

const CACHE_KEY = 'gorentals_delivery_location_v1';
const SCHEMA_VERSION = 1;
const DEFAULT_TTL_MS = 14 * 24 * 60 * 60 * 1000; // 14 Days

export function saveLocationToCache(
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
  },
  source: AddressSource = 'geolocation',
  confidence: LocationConfidence = 'high',
  resolutionType: ResolutionType = 'exact',
  ttlMs = DEFAULT_TTL_MS
): void {
  if (typeof window === 'undefined') return;

  const now = new Date();
  const expiresAt = new Date(now.getTime() + ttlMs);

  const payload: VersionedLocationCache = {
    schemaVersion: SCHEMA_VERSION,
    savedAt: now.toISOString(),
    expiresAt: expiresAt.toISOString(),
    source,
    confidence,
    resolutionType,
    location,
  };

  try {
    localStorage.setItem(CACHE_KEY, JSON.stringify(payload));
  } catch (err) {
    console.warn('[locationCache] Failed to write to localStorage:', err);
  }
}

export function getCachedLocation(): VersionedLocationCache | null {
  if (typeof window === 'undefined') return null;

  try {
    const raw = localStorage.getItem(CACHE_KEY);
    if (!raw) return null;

    const data: VersionedLocationCache = JSON.parse(raw);

    // Schema version mismatch check
    if (data.schemaVersion !== SCHEMA_VERSION) {
      clearLocationCache();
      return null;
    }

    // Expiration check
    if (new Date(data.expiresAt).getTime() < Date.now()) {
      clearLocationCache();
      return null;
    }

    // Integrity check
    if (!data.location || typeof data.location.lat !== 'number' || typeof data.location.lng !== 'number') {
      clearLocationCache();
      return null;
    }

    return data;
  } catch (err) {
    console.warn('[locationCache] Corrupt cache entry detected, clearing:', err);
    clearLocationCache();
    return null;
  }
}

export function clearLocationCache(): void {
  if (typeof window === 'undefined') return;
  try {
    localStorage.removeItem(CACHE_KEY);
    localStorage.removeItem('gorentals_saved_location'); // legacy key cleanup
  } catch {}
}
