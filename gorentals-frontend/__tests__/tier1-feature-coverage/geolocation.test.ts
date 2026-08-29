// gorentals-frontend/__tests__/tier1-feature-coverage/geolocation.test.ts
import { describe, it, expect, beforeEach } from 'vitest';
import { validateVerifiedAddress } from '@/lib/addressValidation';
import { saveLocationToCache, getCachedLocation, clearLocationCache } from '@/lib/locationCache';
import { calculateHaversineDistanceKm } from '../helpers/mockHarness';
import { TEST_LOCATIONS } from '../helpers/fixtures';

describe('Tier 1: Feature Coverage — Geolocation & Address Validation', () => {
  beforeEach(() => {
    localStorage.clear();
    clearLocationCache();
  });

  it('1.8.1 should validate a complete and verified address successfully', () => {
    const validAddress = {
      addressLine: '12th Main Rd, HAL 2nd Stage, Indiranagar',
      city: 'Bengaluru',
      state: 'Karnataka',
      postalCode: '560038',
      lat: TEST_LOCATIONS.bangalore_indiranagar.lat,
      lng: TEST_LOCATIONS.bangalore_indiranagar.lng,
      isVerified: true,
    };

    const result = validateVerifiedAddress(validAddress, { requirePostalCode: true, requireVerification: true });
    expect(result.isValid).toBe(true);
    expect(result.error).toBeUndefined();
  });

  it('1.8.2 should fail validation when required fields (city, state, locality) are missing', () => {
    const missingCity = {
      addressLine: '12th Main Rd',
      state: 'Karnataka',
      lat: 12.9784,
      lng: 77.6408,
      isVerified: true,
    };

    const result = validateVerifiedAddress(missingCity);
    expect(result.isValid).toBe(false);
    expect(result.error).toContain('City is required');
  });

  it('1.8.3 should enforce 6-digit Indian PIN code format when postal code is required', () => {
    const invalidPincode = {
      addressLine: '12th Main Rd',
      city: 'Bengaluru',
      state: 'Karnataka',
      postalCode: '5600', // Only 4 digits
      lat: 12.9784,
      lng: 77.6408,
      isVerified: true,
    };

    const result = validateVerifiedAddress(invalidPincode, { requirePostalCode: true });
    expect(result.isValid).toBe(false);
    expect(result.error).toContain('6-digit Pincode');
  });

  it('1.8.4 should reject coordinates outside valid latitude/longitude bounds', () => {
    const outOfBoundsCoords = {
      addressLine: '12th Main Rd',
      city: 'Bengaluru',
      state: 'Karnataka',
      lat: 120.5, // Invalid lat > 90
      lng: 77.6408,
      isVerified: true,
    };

    const result = validateVerifiedAddress(outOfBoundsCoords, { requireVerification: true });
    expect(result.isValid).toBe(false);
    expect(result.error).toContain('coordinates out of valid range');
  });

  it('1.8.5 should save and retrieve versioned location in client cache', () => {
    const locationData = {
      formattedAddress: 'Indiranagar, Bengaluru, Karnataka 560038',
      locality: 'Indiranagar',
      city: 'Bengaluru',
      state: 'Karnataka',
      postalCode: '560038',
      country: 'India',
      lat: 12.9784,
      lng: 77.6408,
    };

    saveLocationToCache(locationData, 'geolocation', 'high', 'exact');
    const cached = getCachedLocation();

    expect(cached).not.toBeNull();
    expect(cached?.location.city).toBe('Bengaluru');
    expect(cached?.location.postalCode).toBe('560038');
    expect(cached?.confidence).toBe('high');
  });

  it('1.8.6 should accurately calculate distance between renter search point and listing', () => {
    // Distance between Indiranagar (12.9784, 77.6408) and Koramangala (12.9352, 77.6245)
    const distanceKm = calculateHaversineDistanceKm(
      TEST_LOCATIONS.bangalore_indiranagar.lat,
      TEST_LOCATIONS.bangalore_indiranagar.lng,
      12.9352,
      77.6245
    );

    expect(distanceKm).toBeGreaterThan(5);
    expect(distanceKm).toBeLessThan(7);
  });
});
