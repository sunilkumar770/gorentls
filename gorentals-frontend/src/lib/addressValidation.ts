import type { VerifiedAddress, AddressTrustLevel } from '@/types';

export interface AddressValidationOptions {
  requirePostalCode?: boolean;
  requireVerification?: boolean;
  allowManualFallback?: boolean;
  minTrustLevel?: AddressTrustLevel;
  maxAccuracyMeters?: number;
}

export interface AddressValidationResult {
  isValid: boolean;
  error?: string;
  warning?: string;
}

/**
 * Validates a VerifiedAddress structure against GoRentls production standards.
 * Supports Two-Tier verification: Base Location + Unit Details.
 */
export function validateVerifiedAddress(
  address: Partial<VerifiedAddress> | null | undefined,
  options: AddressValidationOptions = {}
): AddressValidationResult {
  const {
    requirePostalCode = false,
    requireVerification = true,
    allowManualFallback = false,
    maxAccuracyMeters = 150,
  } = options;

  if (!address) {
    return { isValid: false, error: 'Address details are required.' };
  }

  const addressLine = (address.addressLine || address.formattedAddress || '').trim();
  const city = (address.city || '').trim();
  const state = (address.state || '').trim();
  const postalCode = (address.postalCode || '').trim();

  if (!addressLine) {
    return { isValid: false, error: 'Street address / locality is required.' };
  }

  if (!city) {
    return { isValid: false, error: 'City is required.' };
  }

  if (!state) {
    return { isValid: false, error: 'State is required.' };
  }

  if (requirePostalCode) {
    if (!postalCode) {
      return { isValid: false, error: 'Pincode is required.' };
    }
    const cleanPincode = postalCode.replace(/\D/g, '');
    if (cleanPincode.length !== 6) {
      return { isValid: false, error: 'Please enter a valid 6-digit Pincode.' };
    }
  }

  // Strict verification checks (coordinates & bounds & verification flag)
  if (requireVerification && !allowManualFallback) {
    const lat = address.lat;
    const lng = address.lng;

    const hasCoordinates =
      typeof lat === 'number' &&
      typeof lng === 'number' &&
      !isNaN(lat) &&
      !isNaN(lng) &&
      lat !== 0 &&
      lng !== 0;

    if (!hasCoordinates) {
      return {
        isValid: false,
        error: 'Please pinpoint your location on the map or select from Google suggestions.',
      };
    }

    if (lat < -90 || lat > 90 || lng < -180 || lng > 180) {
      return {
        isValid: false,
        error: 'Invalid latitude/longitude coordinates out of valid range [-90,90] / [-180,180].',
      };
    }

    if (address.isVerified === false) {
      return {
        isValid: false,
        error: 'Address was modified. Please re-verify using the search suggestions or map pin.',
      };
    }

    if (address.accuracyMeters && address.accuracyMeters > maxAccuracyMeters) {
      return {
        isValid: true,
        warning: `Location accuracy is approximate (~${Math.round(address.accuracyMeters)}m). Please verify the pin location on the map.`,
      };
    }
  }

  return { isValid: true };
}

