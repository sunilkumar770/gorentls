"use client";

import { useEffect, useRef, useState } from "react";
import { MapPin, AlertTriangle, Loader2 } from "lucide-react";
import { useGoogleMaps } from "@/hooks/useGoogleMaps";

export type AddressUpdate = {
  location?: string;
  city?: string;
  state?: string;
};

type Props = {
  location: string;
  city: string;
  state: string;
  onAddressChange: (updates: AddressUpdate) => void;
};

const INPUT =
  "w-full px-4 py-3 bg-surface-subtle border border-border-subtle rounded-xl " +
  "focus:outline-none focus:ring-2 focus:ring-brand-500/20 " +
  "focus:border-brand-500 transition-all text-text-primary placeholder:text-text-muted";

export default function AddressPicker({ location, city, state, onAddressChange }: Props) {
  const { isReady, isLoading, isDisabled, isError } = useGoogleMaps();
  const acInputRef = useRef<HTMLInputElement | null>(null);
  const [detecting, setDetecting] = useState(false);

  const handleDetectLocation = () => {
    if (!navigator.geolocation) {
      alert("Geolocation is not supported by your browser");
      return;
    }

    setDetecting(true);
    navigator.geolocation.getCurrentPosition(
      (position) => {
        const { latitude, longitude } = position.coords;
        
        if (window.google?.maps?.Geocoder) {
          const geocoder = new window.google.maps.Geocoder();
          geocoder.geocode(
            { location: { lat: latitude, lng: longitude } },
            (results, status) => {
              setDetecting(false);
              if (status === "OK" && results?.[0]) {
                const place = results[0];
                let pickedCity = "";
                let pickedState = "";

                for (const comp of place.address_components) {
                  if (comp.types.includes("locality")) {
                    pickedCity = comp.long_name;
                  }
                  if (comp.types.includes("administrative_area_level_2") && !pickedCity) {
                    pickedCity = comp.long_name;
                  }
                  if (comp.types.includes("administrative_area_level_1")) {
                    pickedState = comp.long_name;
                  }
                }

                onAddressChange({
                  location: place.formatted_address ?? "",
                  city: pickedCity,
                  state: pickedState,
                });
              } else {
                alert("Geocoder failed due to: " + status);
              }
            }
          );
        } else {
          setDetecting(false);
          alert("Google Maps Geocoder is not loaded yet.");
        }
      },
      (error) => {
        setDetecting(false);
        alert("Failed to retrieve location: " + error.message);
      },
      { enableHighAccuracy: true, timeout: 5000, maximumAge: 0 }
    );
  };

  useEffect(() => {
    if (!isReady) return;
    if (!acInputRef.current) return;
    if (!window.google?.maps?.places?.Autocomplete) return;

    const ac = new window.google.maps.places.Autocomplete(acInputRef.current, {
      fields: ["formatted_address", "address_components"],
      componentRestrictions: { country: "in" },
    });

    const listener = ac.addListener("place_changed", () => {
      const place = ac.getPlace();
      if (!place.address_components) return;

      let pickedCity  = "";
      let pickedState = "";

      for (const comp of place.address_components) {
        if (comp.types.includes("locality"))
          pickedCity = comp.long_name;
        if (comp.types.includes("administrative_area_level_2") && !pickedCity)
          pickedCity = comp.long_name;
        if (comp.types.includes("administrative_area_level_1"))
          pickedState = comp.long_name;
      }

      onAddressChange({
        location: place.formatted_address ?? "",
        city:     pickedCity,
        state:    pickedState,
      });
    });

    return () => window.google.maps.event.removeListener(listener);
  }, [isReady, onAddressChange]);

  return (
    <div className="space-y-5">

      {/* Google autocomplete — only renders when maps is confirmed ready */}
      {isReady && (
        <div>
          <div className="flex justify-between items-center mb-1.5">
            <label className="block text-sm font-semibold text-text-secondary">
              Search address
            </label>
            <button
              type="button"
              onClick={handleDetectLocation}
              disabled={detecting}
              className="flex items-center gap-1.5 px-3 py-1.5 bg-indigo-50 hover:bg-indigo-100 disabled:bg-slate-100 disabled:opacity-50 text-indigo-700 text-xs font-bold rounded-lg transition-all duration-200 active:scale-95 shadow-sm"
            >
              {detecting ? (
                <Loader2 className="w-3.5 h-3.5 animate-spin" />
              ) : (
                <MapPin className="w-3.5 h-3.5 text-indigo-600" />
              )}
              {detecting ? "Detecting..." : "Detect Current Location"}
            </button>
          </div>
          <div className="relative">
            <MapPin className="absolute left-3 top-1/2 -translate-y-1/2 w-4 h-4 text-brand-600" />
            <input
              ref={acInputRef}
              type="text"
              placeholder="Start typing to search via Google Maps…"
              className="w-full pl-10 pr-4 py-3 bg-surface-subtle border border-border-subtle rounded-xl focus:outline-none focus:ring-2 focus:ring-brand-500/20 focus:border-brand-500 transition-all text-text-primary placeholder:text-text-muted"
            />
          </div>
          <p className="text-xs text-text-muted mt-1.5">
            Selecting a suggestion or clicking "Detect Current Location" auto-fills the fields below.
          </p>
        </div>
      )}

      {/* Loading spinner */}
      {isLoading && (
        <div className="flex items-center gap-2 text-sm text-text-secondary bg-surface-subtle border border-border-subtle rounded-xl px-4 py-3">
          <Loader2 className="w-4 h-4 animate-spin text-brand-600" />
          Loading address autocomplete…
        </div>
      )}

      {/* Disabled / error banner */}
      {(isDisabled || isError) && (
        <div className="flex items-start gap-3 text-sm text-status-warning-text bg-status-warning-bg border border-status-warning-border rounded-xl px-4 py-3">
          <AlertTriangle className="w-4 h-4 mt-0.5 shrink-0 text-status-warning-text" />
          <span>
            {isDisabled
              ? "Google Maps autocomplete is unavailable. Enter the address manually."
              : "Google Maps failed to load. Enter the address manually."}
          </span>
        </div>
      )}

      {/* Manual fields — ALWAYS rendered unconditionally */}
      <div>
        <label className="block text-sm font-semibold text-text-secondary mb-1.5">
          Locality / Neighbourhood *
        </label>
        <input
          type="text"
          required
          value={location}
          onChange={(e) => onAddressChange({ location: e.target.value })}
          placeholder="e.g. Indiranagar"
          className={INPUT}
        />
      </div>

      <div className="grid grid-cols-1 md:grid-cols-2 gap-5">
        <div>
          <label className="block text-sm font-semibold text-text-secondary mb-1.5">City *</label>
          <input
            type="text"
            required
            value={city}
            onChange={(e) => onAddressChange({ city: e.target.value })}
            placeholder="e.g. Hyderabad"
            className={INPUT}
          />
        </div>
        <div>
          <label className="block text-sm font-semibold text-text-secondary mb-1.5">State *</label>
          <input
            type="text"
            required
            value={state}
            onChange={(e) => onAddressChange({ state: e.target.value })}
            placeholder="e.g. Telangana"
            className={INPUT}
          />
        </div>
      </div>
    </div>
  );
}
