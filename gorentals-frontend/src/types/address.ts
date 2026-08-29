// src/types/address.ts — Production Two-Tier Address & Trust Tiering Contract

export type AddressTrustTier = 'HIGH_TRUST' | 'MODERATE_TRUST' | 'LOW_TRUST' | 'UNVERIFIED';

export type AddressSource = 'autocomplete' | 'geolocation' | 'map_pin' | 'url' | 'manual' | 'backfill_geocoded';

export interface VerifiedBaseLocation {
  placeId: string;
  formattedAddress: string;
  lat: number;
  lng: number;
  locality: string;
  city: string;
  state: string;
  pincode: string;
  country: string;
  accuracyMeters?: number | null;
  source: AddressSource;
  trustTier: AddressTrustTier;
  isVerified: boolean;
  verifiedAt?: string | null;
}

export interface UnitDetails {
  doorNumber?: string;   // Flat 402, Shop 12, 4th Floor
  unitNumber?: string;   // Alias for doorNumber
  buildingName?: string; // Signature Towers, Apex Complex
  streetLine2?: string;  // Secondary street
  landmark?: string;     // Near HDFC Bank / Opposite Metro Pillar
}

export interface FullAddressState {
  base: VerifiedBaseLocation;
  unit: UnitDetails;
  rawInput: string;
}
