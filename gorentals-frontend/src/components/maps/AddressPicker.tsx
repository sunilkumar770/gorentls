"use client";

import { useMemo } from "react";
import { VerifiedAddressField } from "./VerifiedAddressField";
import type { VerifiedAddress } from "@/types";

export type AddressUpdate = {
  location?: string;
  address?: string;
  addressLine1?: string;
  addressLine2?: string;
  city?: string;
  state?: string;
  pincode?: string;
  map_url?: string;
  latitude?: number | null;
  longitude?: number | null;
  formatted_address?: string;
  place_id?: string;
  is_verified?: boolean;
};

export interface AddressPickerProps {
  location: string;
  city: string;
  state: string;
  pincode?: string;
  addressLine2?: string;
  map_url?: string;
  latitude?: number | null;
  longitude?: number | null;
  showPincode?: boolean;
  showAddressLine2?: boolean;
  addressLabel?: string;
  addressPlaceholder?: string;
  disabled?: boolean;
  onAddressChange: (updates: AddressUpdate) => void;
}

export default function AddressPicker({
  location,
  city,
  state,
  pincode = "",
  addressLine2 = "",
  map_url = "",
  latitude = null,
  longitude = null,
  showPincode = false,
  showAddressLine2 = false,
  addressLabel,
  addressPlaceholder,
  disabled = false,
  onAddressChange,
}: AddressPickerProps) {
  const verifiedAddressValue: Partial<VerifiedAddress> = useMemo(
    () => ({
      addressLine: location,
      addressLine2,
      city,
      state,
      postalCode: pincode,
      mapUrl: map_url,
      lat: latitude ? Number(latitude) : 0,
      lng: longitude ? Number(longitude) : 0,
      isVerified: !!(latitude && longitude),
    }),
    [location, addressLine2, city, state, pincode, map_url, latitude, longitude]
  );

  const handleVerifiedChange = (nextAddr: VerifiedAddress) => {
    onAddressChange({
      location: nextAddr.addressLine,
      address: nextAddr.addressLine,
      addressLine1: nextAddr.addressLine,
      addressLine2: nextAddr.addressLine2,
      city: nextAddr.city,
      state: nextAddr.state,
      pincode: nextAddr.postalCode,
      map_url: nextAddr.mapUrl,
      latitude: nextAddr.lat || null,
      longitude: nextAddr.lng || null,
      formatted_address: nextAddr.formattedAddress,
      place_id: nextAddr.placeId,
      is_verified: nextAddr.isVerified,
    });
  };

  return (
    <VerifiedAddressField
      value={verifiedAddressValue}
      onChange={handleVerifiedChange}
      requirePostalCode={showPincode}
      showAddressLine2={showAddressLine2}
      addressLabel={addressLabel}
      addressPlaceholder={addressPlaceholder}
      disabled={disabled}
    />
  );
}

export { VerifiedAddressField };
