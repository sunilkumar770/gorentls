import { describe, it, expect, beforeEach, vi } from 'vitest';
import { saveLocationToCache, getCachedLocation, clearLocationCache } from './locationCache';

describe('locationCache Unit Tests', () => {
  beforeEach(() => {
    localStorage.clear();
    vi.restoreAllMocks();
  });

  it('should save and retrieve a valid location from cache', () => {
    const loc = {
      formattedAddress: 'Madhapur, Hyderabad',
      locality: 'Madhapur',
      city: 'Hyderabad',
      state: 'Telangana',
      postalCode: '500081',
      country: 'India',
      lat: 17.4483,
      lng: 78.3915,
    };

    saveLocationToCache(loc, 'geolocation', 'high', 'exact');
    const cached = getCachedLocation();

    expect(cached).not.toBeNull();
    expect(cached?.schemaVersion).toBe(1);
    expect(cached?.confidence).toBe('high');
    expect(cached?.resolutionType).toBe('exact');
    expect(cached?.location.lat).toBe(17.4483);
    expect(cached?.location.city).toBe('Hyderabad');
  });

  it('should return null and clear cache if cache entry is expired', () => {
    const loc = {
      formattedAddress: 'Madhapur, Hyderabad',
      locality: 'Madhapur',
      city: 'Hyderabad',
      state: 'Telangana',
      postalCode: '500081',
      country: 'India',
      lat: 17.4483,
      lng: 78.3915,
    };

    // Save with negative TTL (already expired)
    saveLocationToCache(loc, 'geolocation', 'high', 'exact', -1000);
    const cached = getCachedLocation();

    expect(cached).toBeNull();
    expect(localStorage.getItem('gorentals_delivery_location_v1')).toBeNull();
  });

  it('should return null if schema version mismatches', () => {
    const payload = {
      schemaVersion: 999, // mismatch
      savedAt: new Date().toISOString(),
      expiresAt: new Date(Date.now() + 1000000).toISOString(),
      location: { lat: 17.44, lng: 78.39 },
    };

    localStorage.setItem('gorentals_delivery_location_v1', JSON.stringify(payload));
    const cached = getCachedLocation();

    expect(cached).toBeNull();
  });

  it('should properly clear location cache', () => {
    saveLocationToCache(
      {
        formattedAddress: 'Hitec City',
        locality: 'Hitec City',
        city: 'Hyderabad',
        state: 'Telangana',
        postalCode: '500081',
        country: 'India',
        lat: 17.45,
        lng: 78.38,
      },
      'geolocation',
      'high',
      'exact'
    );

    clearLocationCache();
    expect(getCachedLocation()).toBeNull();
  });
});
