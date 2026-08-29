import { describe, it, expect } from 'vitest';
import { validateVerifiedAddress } from './addressValidation';
import type { VerifiedAddress } from '@/types';

describe('validateVerifiedAddress Unit Tests', () => {
  const validAddress: VerifiedAddress = {
    addressLine: 'Flat 402, Signature Towers, Madhapur',
    formattedAddress: 'Madhapur, Hyderabad, Telangana 500081, India',
    placeId: 'ChIJVXUqfI6TyzsR',
    lat: 17.4486,
    lng: 78.3908,
    locality: 'Madhapur',
    city: 'Hyderabad',
    state: 'Telangana',
    postalCode: '500081',
    country: 'India',
    source: 'autocomplete',
    trustLevel: 'HIGH_TRUST',
    isVerified: true,
  };

  it('should pass for a completely verified address with postal code', () => {
    const result = validateVerifiedAddress(validAddress, { requirePostalCode: true, requireVerification: true });
    expect(result.isValid).toBe(true);
    expect(result.error).toBeUndefined();
  });

  it('should reject if addressLine or city or state is missing', () => {
    const missingCity = { ...validAddress, city: '' };
    const res = validateVerifiedAddress(missingCity);
    expect(res.isValid).toBe(false);
    expect(res.error).toContain('City is required');
  });

  it('should reject if postal code is required and missing or invalid length', () => {
    const badPincode = { ...validAddress, postalCode: '500' };
    const res = validateVerifiedAddress(badPincode, { requirePostalCode: true });
    expect(res.isValid).toBe(false);
    expect(res.error).toContain('valid 6-digit Pincode');
  });

  it('should reject unverified address when strict verification is required', () => {
    const tampered = { ...validAddress, isVerified: false };
    const res = validateVerifiedAddress(tampered, { requireVerification: true, allowManualFallback: false });
    expect(res.isValid).toBe(false);
    expect(res.error).toContain('Address was modified');
  });

  it('should reject if coordinates are missing when verification is required', () => {
    const noCoords = { ...validAddress, lat: 0, lng: 0 };
    const res = validateVerifiedAddress(noCoords, { requireVerification: true, allowManualFallback: false });
    expect(res.isValid).toBe(false);
    expect(res.error).toContain('pinpoint your location');
  });

  it('should reject invalid coordinates outside [-90,90] and [-180,180]', () => {
    const badLat = { ...validAddress, lat: 95.5 };
    const res = validateVerifiedAddress(badLat, { requireVerification: true });
    expect(res.isValid).toBe(false);
    expect(res.error).toContain('Invalid latitude/longitude coordinates');

    const badLng = { ...validAddress, lng: -190.2 };
    const resLng = validateVerifiedAddress(badLng, { requireVerification: true });
    expect(resLng.isValid).toBe(false);
    expect(resLng.error).toContain('Invalid latitude/longitude coordinates');
  });

  it('should emit warning if accuracy exceeds maxAccuracyMeters', () => {
    const impreciseAddress = { ...validAddress, accuracyMeters: 300 };
    const res = validateVerifiedAddress(impreciseAddress, { maxAccuracyMeters: 100 });
    expect(res.isValid).toBe(true);
    expect(res.warning).toContain('Location accuracy is approximate (~300m)');
  });

  it('should allow manual fallback if allowManualFallback is true', () => {
    const manualAddress = {
      addressLine: '123 Test Street',
      city: 'Hyderabad',
      state: 'Telangana',
      postalCode: '500081',
      country: 'India',
      source: 'manual' as const,
      trustLevel: 'UNVERIFIED' as const,
      isVerified: false,
    };
    const res = validateVerifiedAddress(manualAddress, { requirePostalCode: true, allowManualFallback: true });
    expect(res.isValid).toBe(true);
  });
});
