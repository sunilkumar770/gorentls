'use client';

import React, { useState, useEffect, useRef, useCallback, useMemo } from 'react';
import { useGoogleMapsLoader } from '@/lib/googleMapsLoader';
import { 
  MapPin, 
  Navigation, 
  Search, 
  CheckCircle2, 
  AlertTriangle, 
  Loader2, 
  ExternalLink, 
  Link as LinkIcon, 
  ShieldCheck, 
  RefreshCw,
  Building,
  Home,
  Compass,
  Edit3,
  XCircle
} from 'lucide-react';
import { toast } from 'react-hot-toast';
import { logLocationDiagnostic } from '@/lib/reverseGeocode';
import type { VerifiedAddress, VerifiedBaseLocation, AddressSource, AddressTrustLevel } from '@/types';

export type LocationDetectionStatus = 'idle' | 'detecting' | 'locating' | 'verified' | 'low-accuracy' | 'denied' | 'manual';

export interface VerifiedAddressFieldProps {
  value: Partial<VerifiedAddress>;
  onChange: (address: VerifiedAddress) => void;
  showAddressLine2?: boolean;
  requirePostalCode?: boolean;
  addressLabel?: string;
  addressPlaceholder?: string;
  showDetectLocation?: boolean; // Always true by default
  alwaysShowDetect?: boolean;   // When true, Detect button stays visible even when address is verified
  liveSuggestions?: boolean;    // Always true by default
  livePinDrag?: boolean;        // Always true by default
  disabled?: boolean;
  className?: string;
}

export function VerifiedAddressField({
  value,
  onChange,
  showAddressLine2 = true,
  requirePostalCode = false,
  addressLabel = 'Street Address / Locality *',
  addressPlaceholder = 'Enter city, locality, landmark, or pincode manually...',
  showDetectLocation = true,
  alwaysShowDetect = false,
  liveSuggestions = true,
  livePinDrag = true,
  disabled = false,
  className = '',
}: VerifiedAddressFieldProps) {
  const { isLoaded, loadError } = useGoogleMapsLoader();

  // Progressive Status State Machine
  const [status, setStatus] = useState<LocationDetectionStatus>(() => {
    if (value.isVerified && value.trustLevel === 'HIGH_TRUST') return 'verified';
    if (value.isVerified && value.trustLevel === 'MODERATE_TRUST') return 'low-accuracy';
    if (value.addressLine) return 'manual';
    return 'idle';
  });

  // Geolocation Permission & Guidance State
  const [permissionState, setPermissionState] = useState<'prompt' | 'granted' | 'denied' | 'unknown'>('unknown');
  const [showPermissionGuide, setShowPermissionGuide] = useState(false);

  // Autocomplete suggestions state
  const [searchInput, setSearchInput] = useState(value.formattedAddress || value.addressLine || '');
  const [suggestions, setSuggestions] = useState<google.maps.places.AutocompletePrediction[]>([]);
  const [isSearching, setIsSearching] = useState(false);
  const [showSuggestions, setShowSuggestions] = useState(false);

  // Link resolution & Map toggles
  const [isResolvingUrl, setIsResolvingUrl] = useState(false);
  const [urlInput, setUrlInput] = useState('');
  const [showUrlField, setShowUrlField] = useState(false);
  const [showMap, setShowMap] = useState(true);
  const [isChangingBase, setIsChangingBase] = useState(false);

  // Unit & secondary details (Tier 2 - Mutable)
  const [unitNumber, setUnitNumber] = useState(value.unitNumber || '');
  const [buildingName, setBuildingName] = useState(value.buildingName || '');
  const [landmark, setLandmark] = useState(value.landmark || value.addressLine2 || '');

  // References
  const searchContainerRef = useRef<HTMLDivElement>(null);
  const sessionTokenRef = useRef<google.maps.places.AutocompleteSessionToken | null>(null);
  const autocompleteServiceRef = useRef<google.maps.places.AutocompleteService | null>(null);
  const placesServiceRef = useRef<google.maps.places.PlacesService | null>(null);
  const mapRef = useRef<google.maps.Map | null>(null);
  const markerRef = useRef<google.maps.Marker | null>(null);
  const mapContainerRef = useRef<HTMLDivElement>(null);

  const defaultCenter = useMemo(() => ({
    lat: value.lat && value.lat !== 0 ? value.lat : 17.385044, // Default to Hyderabad
    lng: value.lng && value.lng !== 0 ? value.lng : 78.486671,
  }), [value.lat, value.lng]);

  // Sync unit details when parent value changes
  useEffect(() => {
    if (value.unitNumber !== undefined) setUnitNumber(value.unitNumber);
    if (value.buildingName !== undefined) setBuildingName(value.buildingName);
    if (value.landmark !== undefined) setLandmark(value.landmark);
  }, [value.unitNumber, value.buildingName, value.landmark]);

  // Close suggestions when clicked outside
  useEffect(() => {
    const handleClickOutside = (event: MouseEvent) => {
      if (searchContainerRef.current && !searchContainerRef.current.contains(event.target as Node)) {
        setShowSuggestions(false);
      }
    };
    document.addEventListener('mousedown', handleClickOutside);
    return () => document.removeEventListener('mousedown', handleClickOutside);
  }, []);

  // Initialize Autocomplete and Places Services
  useEffect(() => {
    if (!isLoaded || !window.google?.maps?.places) return;

    if (!sessionTokenRef.current) {
      sessionTokenRef.current = new window.google.maps.places.AutocompleteSessionToken();
    }
    if (!autocompleteServiceRef.current) {
      autocompleteServiceRef.current = new window.google.maps.places.AutocompleteService();
    }
    if (!placesServiceRef.current && mapContainerRef.current) {
      placesServiceRef.current = new window.google.maps.places.PlacesService(
        mapRef.current || document.createElement('div')
      );
    }
  }, [isLoaded]);

  // Helper to compose full street address line from unit details + base formatted address
  const composeAddressLine = useCallback((base: Partial<VerifiedBaseLocation>, unit: string, bld: string, lm: string) => {
    const parts: string[] = [];
    if (unit.trim()) parts.push(unit.trim());
    if (bld.trim()) parts.push(bld.trim());
    if (lm.trim()) parts.push(`Near ${lm.trim()}`);
    if (base.locality && base.locality !== bld) parts.push(base.locality);
    else if (base.formattedAddress) parts.push(base.formattedAddress);
    return parts.join(', ') || base.formattedAddress || '';
  }, []);

  // Update complete address object and notify parent
  const emitAddressUpdate = useCallback((
    baseLocation: Partial<VerifiedBaseLocation>,
    overrideUnit?: string,
    overrideBuilding?: string,
    overrideLandmark?: string
  ) => {
    const currentUnit = overrideUnit !== undefined ? overrideUnit : unitNumber;
    const currentBld = overrideBuilding !== undefined ? overrideBuilding : buildingName;
    const currentLm = overrideLandmark !== undefined ? overrideLandmark : landmark;

    const fullComposedLine = composeAddressLine(baseLocation, currentUnit, currentBld, currentLm);
    const lat = baseLocation.lat !== undefined ? baseLocation.lat : (value.lat || 0);
    const lng = baseLocation.lng !== undefined ? baseLocation.lng : (value.lng || 0);
    const generatedMapUrl = lat && lng ? `https://www.google.com/maps?q=${lat},${lng}` : value.mapUrl || '';

    const newAddress: VerifiedAddress = {
      addressLine: fullComposedLine,
      addressLine2: [currentUnit, currentBld, currentLm].filter(Boolean).join(', '),
      unitNumber: currentUnit,
      buildingName: currentBld,
      landmark: currentLm,
      streetLine2: currentLm,
      formattedAddress: baseLocation.formattedAddress || value.formattedAddress || fullComposedLine,
      placeId: baseLocation.placeId || value.placeId || '',
      locality: baseLocation.locality || value.locality || '',
      city: baseLocation.city || value.city || '',
      state: baseLocation.state || value.state || '',
      postalCode: baseLocation.postalCode || value.postalCode || '',
      country: baseLocation.country || value.country || 'India',
      lat,
      lng,
      accuracyMeters: baseLocation.accuracyMeters !== undefined ? baseLocation.accuracyMeters : value.accuracyMeters,
      mapUrl: baseLocation.source === 'url' && value.mapUrl ? value.mapUrl : generatedMapUrl,
      source: baseLocation.source || value.source || 'manual',
      trustLevel: baseLocation.trustLevel || value.trustLevel || 'UNVERIFIED',
      isVerified: baseLocation.isVerified !== undefined ? baseLocation.isVerified : (value.isVerified ?? false),
      verifiedAt: baseLocation.verifiedAt || value.verifiedAt || (baseLocation.isVerified ? new Date().toISOString() : null),
      schemaVersion: 1,
    };

    // Persist location so user is never forced to prompt on every visit
    if (typeof window !== 'undefined' && (newAddress.lat || newAddress.city)) {
      try {
        localStorage.setItem('gorentals_saved_location', JSON.stringify({
          city: newAddress.city,
          state: newAddress.state,
          postalCode: newAddress.postalCode,
          locality: newAddress.locality,
          lat: newAddress.lat,
          lng: newAddress.lng,
          formattedAddress: newAddress.formattedAddress,
          placeId: newAddress.placeId,
          isVerified: newAddress.isVerified,
          trustLevel: newAddress.trustLevel,
          source: newAddress.source,
        }));
      } catch {}
    }

    onChange(newAddress);
  }, [unitNumber, buildingName, landmark, composeAddressLine, value, onChange]);

  // Prepopulate from saved location on mount if empty
  useEffect(() => {
    if (!value.lat && !value.addressLine && typeof window !== 'undefined') {
      try {
        const saved = localStorage.getItem('gorentals_saved_location');
        if (saved) {
          const parsed = JSON.parse(saved);
          if (parsed && (parsed.lat || parsed.city)) {
            emitAddressUpdate(parsed);
          }
        }
      } catch {}
    }
  }, [emitAddressUpdate, value.lat, value.addressLine]);

  // Handler when user edits unit details (Tier 2 - does NOT invalidate isVerified)
  const handleUnitDetailChange = (type: 'unit' | 'building' | 'landmark', newText: string) => {
    if (type === 'unit') {
      setUnitNumber(newText);
      emitAddressUpdate(value, newText, buildingName, landmark);
    } else if (type === 'building') {
      setBuildingName(newText);
      emitAddressUpdate(value, unitNumber, newText, landmark);
    } else if (type === 'landmark') {
      setLandmark(newText);
      emitAddressUpdate(value, unitNumber, buildingName, newText);
    }
  };

  // ── 1. Live Debounced Autocomplete Query (300ms) ───────────────────
  useEffect(() => {
    if (!liveSuggestions || !searchInput || searchInput.trim().length < 3 || isChangingBase === false && value.isVerified) {
      setSuggestions([]);
      setIsSearching(false);
      return;
    }

    setIsSearching(true);
    const timer = setTimeout(() => {
      if (!autocompleteServiceRef.current || !window.google?.maps?.places) {
        setIsSearching(false);
        return;
      }

      autocompleteServiceRef.current.getPlacePredictions(
        {
          input: searchInput.trim(),
          componentRestrictions: { country: 'in' },
          sessionToken: sessionTokenRef.current || undefined,
        },
        (predictions, statusRes) => {
          setIsSearching(false);
          if (statusRes === window.google.maps.places.PlacesServiceStatus.OK && predictions) {
            setSuggestions(predictions);
            setShowSuggestions(true);
          } else {
            setSuggestions([]);
          }
        }
      );
    }, 300);

    return () => clearTimeout(timer);
  }, [searchInput, isLoaded, liveSuggestions, isChangingBase, value.isVerified]);

  // ── 2. Handle Suggestion Selection (Instant Auto-Fill) ─────────────
  const handleSelectSuggestion = (prediction: google.maps.places.AutocompletePrediction) => {
    if (!placesServiceRef.current && mapRef.current) {
      placesServiceRef.current = new window.google.maps.places.PlacesService(mapRef.current);
    }
    if (!placesServiceRef.current) {
      placesServiceRef.current = new window.google.maps.places.PlacesService(document.createElement('div'));
    }

    setStatus('locating');
    setShowSuggestions(false);
    setSearchInput(prediction.description);

    placesServiceRef.current.getDetails(
      {
        placeId: prediction.place_id,
        fields: ['address_components', 'geometry', 'formatted_address', 'name', 'place_id'],
        sessionToken: sessionTokenRef.current || undefined,
      },
      (place, detailStatus) => {
        if (detailStatus !== window.google.maps.places.PlacesServiceStatus.OK || !place?.geometry?.location) {
          toast.error('Could not fetch place coordinates.');
          setStatus('idle');
          return;
        }

        const lat = place.geometry.location.lat();
        const lng = place.geometry.location.lng();

        let pickedCity = '';
        let pickedState = '';
        let pickedLocality = '';
        let pickedPincode = '';

        if (place.address_components) {
          for (const comp of place.address_components) {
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
            }
          }
        }

        const baseLoc: VerifiedBaseLocation = {
          placeId: place.place_id || prediction.place_id,
          formattedAddress: place.formatted_address || place.name || prediction.description,
          locality: pickedLocality,
          city: pickedCity,
          state: pickedState,
          postalCode: pickedPincode,
          country: 'India',
          lat: Number(lat.toFixed(7)),
          lng: Number(lng.toFixed(7)),
          accuracyMeters: null,
          source: 'autocomplete',
          trustLevel: 'HIGH_TRUST',
          isVerified: true,
          verifiedAt: new Date().toISOString(),
        };

        // Reset session token for next search session
        sessionTokenRef.current = new window.google.maps.places.AutocompleteSessionToken();
        setIsChangingBase(false);
        setStatus('verified');

        emitAddressUpdate(baseLoc);
        updateMapCenter(lat, lng);
        toast.success('Location verified and filled!');
      }
    );
  };

  // ── 3. Reverse Geocoding Helper (with Offline/No-Billing GPS Fallback) ───
  const reverseGeocode = useCallback(
    (lat: number, lng: number, source: AddressSource, trustLevel: AddressTrustLevel, accuracy?: number | null) => {
      // Fallback base location when Google Geocoder is unreachable or billing disabled
      const fallbackBaseLoc: VerifiedBaseLocation = {
        placeId: '',
        formattedAddress: value.formattedAddress || `GPS Location (${lat.toFixed(5)}, ${lng.toFixed(5)})`,
        locality: value.locality || '',
        city: value.city || '',
        state: value.state || '',
        postalCode: value.postalCode || '',
        country: 'India',
        lat: Number(lat.toFixed(7)),
        lng: Number(lng.toFixed(7)),
        accuracyMeters: accuracy || null,
        source,
        trustLevel,
        isVerified: true,
        verifiedAt: new Date().toISOString(),
      };

      if (!window.google?.maps?.Geocoder) {
        setIsChangingBase(false);
        setSearchInput(fallbackBaseLoc.formattedAddress);
        setStatus(accuracy && accuracy > 100 ? 'low-accuracy' : 'verified');
        emitAddressUpdate(fallbackBaseLoc);
        toast.success('Current GPS coordinates captured! Enter city & locality details below.');
        return;
      }

      try {
        const geocoder = new window.google.maps.Geocoder();
        geocoder.geocode({ location: { lat, lng } }, (results, geocodeStatus) => {
          if (geocodeStatus === 'OK' && results && results[0]) {
            const place = results[0];
            let pickedCity = '';
            let pickedState = '';
            let pickedLocality = '';
            let pickedPincode = '';

            for (const comp of place.address_components) {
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
              }
            }

            const baseLoc: VerifiedBaseLocation = {
              placeId: place.place_id || '',
              formattedAddress: place.formatted_address || `${lat.toFixed(6)}, ${lng.toFixed(6)}`,
              locality: pickedLocality,
              city: pickedCity,
              state: pickedState,
              postalCode: pickedPincode,
              country: 'India',
              lat: Number(lat.toFixed(7)),
              lng: Number(lng.toFixed(7)),
              accuracyMeters: accuracy || null,
              source,
              trustLevel,
              isVerified: true,
              verifiedAt: new Date().toISOString(),
            };

            setIsChangingBase(false);
            setSearchInput(baseLoc.formattedAddress);
            setStatus(accuracy && accuracy > 100 ? 'low-accuracy' : 'verified');
            emitAddressUpdate(baseLoc);
          } else {
            // Geocoding API returned non-OK (e.g. REQUEST_DENIED / OVER_QUERY_LIMIT) - use GPS fallback
            setIsChangingBase(false);
            setSearchInput(fallbackBaseLoc.formattedAddress);
            setStatus(accuracy && accuracy > 100 ? 'low-accuracy' : 'verified');
            emitAddressUpdate(fallbackBaseLoc);
            toast.success('Current GPS coordinates captured! Enter city & locality details below.');
          }
        });
      } catch (err) {
        setIsChangingBase(false);
        setSearchInput(fallbackBaseLoc.formattedAddress);
        setStatus('verified');
        emitAddressUpdate(fallbackBaseLoc);
      }
    },
    [emitAddressUpdate, value]
  );

  // ── 4. Interactive Map Initializer ─────────────────────────────────
  const updateMapCenter = useCallback((lat: number, lng: number) => {
    if (mapRef.current) {
      const pos = { lat, lng };
      mapRef.current.panTo(pos);
      mapRef.current.setZoom(16);
      if (markerRef.current) {
        markerRef.current.setPosition(pos);
      }
    }
  }, []);

  // ── 5. Real-Time Detect My Location Handler ───────────────────────
  const handleDetectLocation = useCallback(() => {
    logLocationDiagnostic('detection_started', { permissionState });

    if (typeof window === 'undefined' || !('geolocation' in navigator)) {
      logLocationDiagnostic('detection_error', { reason: 'not_supported' });
      toast.error('Geolocation is not supported by your browser. Please select location manually.');
      setStatus('manual');
      return;
    }

    if (window.isSecureContext === false) {
      logLocationDiagnostic('detection_error', { reason: 'insecure_context' });
      toast.error('Geolocation requires a secure connection (HTTPS or localhost).');
      setStatus('manual');
      return;
    }

    setStatus('detecting');

    const onSuccess = (position: GeolocationPosition) => {
      setStatus('locating');
      setShowPermissionGuide(false);
      const lat = position.coords.latitude;
      const lng = position.coords.longitude;
      const accuracy = position.coords.accuracy;

      logLocationDiagnostic('detection_success', { lat, lng, accuracy });
      const trust: AddressTrustLevel = accuracy <= 100 ? 'HIGH_TRUST' : 'MODERATE_TRUST';
      reverseGeocode(lat, lng, 'geolocation', trust, accuracy);
      updateMapCenter(lat, lng);

      if (accuracy > 100) {
        toast(`Approximate location detected (~${Math.round(accuracy)}m). Please adjust pin if needed.`, {
          icon: '📍',
        });
      } else {
        toast.success('Current location detected with high precision!');
      }
    };

    const onError = (error: GeolocationPositionError, isRetry = false) => {
      logLocationDiagnostic('detection_error', { code: error.code, message: error.message, isRetry });

      if (error.code === error.PERMISSION_DENIED) {
        setStatus('denied');
        setPermissionState('denied');
        setShowPermissionGuide(true);
        toast.error('Location blocked. Enable it from browser site settings.', {
          duration: 6000,
        });
        return;
      }

      if (error.code === error.POSITION_UNAVAILABLE) {
        setStatus('manual');
        toast.error("Couldn't determine your location. Select manually.");
        return;
      }

      if (error.code === error.TIMEOUT) {
        if (!isRetry) {
          console.warn('[VerifiedAddressField] Geolocation timed out, retrying once with relaxed cache...');
          navigator.geolocation.getCurrentPosition(
            onSuccess,
            (retryErr) => onError(retryErr, true),
            { enableHighAccuracy: false, timeout: 10000, maximumAge: 300000 }
          );
          return;
        }

        setStatus('manual');
        toast.error('Location request timed out. Select manually or retry.');
        return;
      }

      setStatus('manual');
      toast.error('Unable to fetch GPS location. Please select manually.');
    };

    navigator.geolocation.getCurrentPosition(
      onSuccess,
      (err) => onError(err, false),
      { enableHighAccuracy: false, timeout: 10000, maximumAge: 300000 }
    );
  }, [reverseGeocode, updateMapCenter, permissionState]);

  // Listen to browser permission state changes reactively
  useEffect(() => {
    if (typeof navigator === 'undefined' || !navigator.permissions?.query) return;
    let permissionStatus: PermissionStatus | null = null;

    navigator.permissions
      .query({ name: 'geolocation' as PermissionName })
      .then((statusObj) => {
        permissionStatus = statusObj;
        setPermissionState(statusObj.state);
        statusObj.onchange = () => {
          setPermissionState(statusObj.state);
          if (statusObj.state === 'granted') {
            setShowPermissionGuide(false);
            handleDetectLocation();
          } else if (statusObj.state === 'denied') {
            setPermissionState('denied');
          }
        };
      })
      .catch(() => {
        setPermissionState('unknown');
      });

    return () => {
      if (permissionStatus) {
        permissionStatus.onchange = null;
      }
    };
  }, [handleDetectLocation]);

  // ── 6. Short-Link / Google Maps Link Resolver ─────────────────────
  const handleResolveLink = async () => {
    if (!urlInput.trim()) {
      toast.error('Please enter a Google Maps link.');
      return;
    }

    try {
      setIsResolvingUrl(true);
      setStatus('locating');
      const res = await fetch('/api/maps/resolve-link', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ url: urlInput.trim() }),
      });

      const data = await res.json();

      if (!res.ok || !data.success) {
        toast.error(data.error || 'Could not parse coordinates from this Google Maps link.');
        setStatus('manual');
        return;
      }

      const base = data.baseLocation as VerifiedBaseLocation;
      setIsChangingBase(false);
      setShowUrlField(false);
      setUrlInput('');
      setSearchInput(base.formattedAddress);
      setStatus('verified');

      emitAddressUpdate(base);
      updateMapCenter(base.lat, base.lng);
      toast.success('Google Maps location link successfully resolved!');
    } catch (err) {
      console.error('Resolve link error:', err);
      toast.error('Network error resolving Google Maps link.');
      setStatus('manual');
    } finally {
      setIsResolvingUrl(false);
    }
  };

  // ── 7. Manual Input Tamper / Custom Typing Handler ─────────────────
  const handleSearchInputChange = (e: React.ChangeEvent<HTMLInputElement>) => {
    const text = e.target.value;
    setSearchInput(text);

    // If user modifies search text freely without picking a place, instantly mark as unverified
    if (value.isVerified) {
      setStatus('manual');
      emitAddressUpdate({
        ...value,
        formattedAddress: text,
        placeId: '',
        isVerified: false,
        trustLevel: 'UNVERIFIED',
      });
    }
  };

  const hasVerifiedBase = Boolean(value.isVerified && value.lat && value.lng);

  return (
    <div className={`space-y-6 ${className}`}>
      {/* ── TIER 1: VERIFIED BASE LOCATION (REAL-TIME STATUS) ──────── */}
      <div className="p-5 rounded-2xl border border-[var(--border)] bg-[var(--surface)] shadow-sm space-y-4">
        <div className="flex items-center justify-between">
          <div className="flex items-center gap-2">
            <Compass className="w-5 h-5 text-[var(--brand)]" />
            <h3 className="font-semibold text-sm text-[var(--text)] uppercase tracking-wider">
              Verified Base Location
            </h3>
          </div>

          {/* Progressive Real-Time Live Status Badge */}
          <div className="flex items-center gap-2">
            {status === 'detecting' && (
              <span className="inline-flex items-center gap-1.5 px-3 py-1 rounded-full text-xs font-bold bg-blue-500/10 text-blue-600 border border-blue-500/20 animate-pulse">
                <Loader2 className="w-3.5 h-3.5 animate-spin" />
                Detecting…
              </span>
            )}

            {status === 'locating' && (
              <span className="inline-flex items-center gap-1.5 px-3 py-1 rounded-full text-xs font-bold bg-indigo-500/10 text-indigo-600 border border-indigo-500/20 animate-pulse">
                <Loader2 className="w-3.5 h-3.5 animate-spin" />
                Locating on map…
              </span>
            )}

            {status === 'verified' && hasVerifiedBase && (
              <span className="inline-flex items-center gap-1.5 px-3 py-1 rounded-full text-xs font-bold bg-emerald-500/10 text-emerald-600 border border-emerald-500/20">
                <CheckCircle2 className="w-3.5 h-3.5" />
                Verified ✓
              </span>
            )}

            {status === 'low-accuracy' && hasVerifiedBase && (
              <span className="inline-flex items-center gap-1.5 px-3 py-1 rounded-full text-xs font-bold bg-amber-500/10 text-amber-600 border border-amber-500/20">
                <AlertTriangle className="w-3.5 h-3.5" />
                Location Pinned
              </span>
            )}

            {status === 'denied' && (
              <span className="inline-flex items-center gap-1.5 px-3 py-1 rounded-full text-xs font-bold bg-rose-500/10 text-rose-600 border border-rose-500/20">
                <XCircle className="w-3.5 h-3.5" />
                Permission Denied
              </span>
            )}

            {(status === 'manual' || !hasVerifiedBase) && status !== 'detecting' && status !== 'locating' && status !== 'denied' && (
              <span className="inline-flex items-center gap-1.5 px-2.5 py-1 rounded-full text-xs font-medium bg-amber-500/10 text-amber-600 border border-amber-500/20">
                <AlertTriangle className="w-3.5 h-3.5" />
                Unverified Location
              </span>
            )}

            {hasVerifiedBase && !isChangingBase && (
              <button
                type="button"
                onClick={() => setIsChangingBase(true)}
                className="text-xs font-semibold text-[var(--brand)] hover:underline flex items-center gap-1 ml-1"
              >
                <Edit3 className="w-3 h-3" />
                Change
              </button>
            )}
          </div>
        </div>

        {/* Selected Base Location Display Card */}
        {hasVerifiedBase && !isChangingBase && (
          <div className="p-4 rounded-xl bg-[var(--surface-raised)] border border-[var(--border)] flex flex-col gap-2">
            <div className="flex items-start gap-3">
              <MapPin className="w-5 h-5 text-[var(--brand)] mt-0.5 shrink-0" />
              <div className="flex-1 min-w-0">
                <p className="text-sm font-semibold text-[var(--text)] leading-snug">
                  {value.formattedAddress || value.locality || 'Verified Google Maps Location'}
                </p>
                <div className="flex flex-wrap items-center gap-x-3 gap-y-1 text-xs text-[var(--text-muted)] mt-1.5">
                  {value.locality && <span><strong>Locality:</strong> {value.locality}</span>}
                  {value.city && <span><strong>City:</strong> {value.city}</span>}
                  {value.state && <span><strong>State:</strong> {value.state}</span>}
                  {value.postalCode && <span><strong>Pincode:</strong> {value.postalCode}</span>}
                  <span><strong>Coordinates:</strong> {value.lat?.toFixed(5)}, {value.lng?.toFixed(5)}</span>
                </div>
              </div>
            </div>
          </div>
        )}

        {/* Always-Visible Detect Button (when alwaysShowDetect=true and address already verified) */}
        {alwaysShowDetect && showDetectLocation && hasVerifiedBase && !isChangingBase && (
          <div className="flex items-center gap-2 pt-1">
            <button
              type="button"
              onClick={handleDetectLocation}
              disabled={disabled || status === 'detecting' || status === 'locating'}
              className="h-10 px-4 rounded-xl bg-brand-500 hover:bg-brand-600 active:scale-98 text-white text-xs font-bold flex items-center gap-2 transition shadow-sm disabled:opacity-60"
              title="Re-detect current location and update address"
            >
              {status === 'detecting' || status === 'locating' ? (
                <Loader2 className="w-3.5 h-3.5 animate-spin text-white" />
              ) : (
                <Navigation className="w-3.5 h-3.5 text-white" />
              )}
              📍 Use My Current Location
            </button>
            <span className="text-xs text-[var(--text-muted)]">or</span>
            <button
              type="button"
              onClick={() => setIsChangingBase(true)}
              className="text-xs font-semibold text-[var(--brand)] hover:underline"
            >
              Search a different address
            </button>
          </div>
        )}

        {/* Search & Location Action Bar (Real-Time Autocomplete & Geolocation) */}
        {(!hasVerifiedBase || isChangingBase) && (
          <div className="space-y-3 pt-1 animate-in fade-in duration-300">
            {/* Search Input Bar + Suggestions Dropdown */}
            <div ref={searchContainerRef} className="relative flex flex-col sm:flex-row items-stretch sm:items-center gap-2">
              <div className="relative flex-1">
                <Search className="absolute left-3.5 top-1/2 -translate-y-1/2 w-4 h-4 text-[var(--text-muted)] pointer-events-none" />
                <input
                  type="text"
                  value={searchInput}
                  onChange={handleSearchInputChange}
                  onFocus={() => { if (suggestions.length > 0) setShowSuggestions(true); }}
                  placeholder={addressPlaceholder}
                  disabled={disabled || !isLoaded}
                  className="w-full h-11 pl-10 pr-10 bg-[var(--surface-raised)] border border-[var(--border)] rounded-xl text-sm text-[var(--text)] focus:ring-2 focus:ring-[var(--brand)]/20 focus:border-[var(--brand)] outline-none transition"
                />
                {isSearching && (
                  <Loader2 className="absolute right-3.5 top-1/2 -translate-y-1/2 w-4 h-4 text-[var(--brand)] animate-spin" />
                )}

                {/* Floating Autocomplete Predictions Dropdown */}
                {showSuggestions && suggestions.length > 0 && (
                  <div className="absolute left-0 right-0 top-full mt-1 bg-[var(--surface)] border border-[var(--border)] rounded-xl shadow-xl z-50 max-h-60 overflow-y-auto divide-y divide-[var(--border)] animate-in fade-in zoom-in-95 duration-150">
                    {suggestions.map((item) => (
                      <button
                        key={item.place_id}
                        type="button"
                        onClick={() => handleSelectSuggestion(item)}
                        className="w-full px-4 py-3 text-left hover:bg-[var(--surface-hover)] flex items-start gap-3 transition"
                      >
                        <MapPin className="w-4 h-4 text-[var(--brand)] shrink-0 mt-0.5" />
                        <div className="flex-1 min-w-0">
                          <p className="text-sm font-semibold text-[var(--text)] truncate">
                            {item.structured_formatting?.main_text || item.description}
                          </p>
                          <p className="text-xs text-[var(--text-muted)] truncate">
                            {item.structured_formatting?.secondary_text || ''}
                          </p>
                        </div>
                      </button>
                    ))}
                  </div>
                )}
              </div>

              {/* Universal "Detect My Location" Button */}
              {showDetectLocation && (
                <button
                  type="button"
                  onClick={handleDetectLocation}
                  disabled={disabled || status === 'detecting' || status === 'locating'}
                  className="h-11 px-4 rounded-xl bg-brand-500 hover:bg-brand-600 active:scale-98 text-white text-sm font-bold flex items-center justify-center gap-2 shrink-0 transition shadow-sm"
                  title="Use GPS to pinpoint your current location"
                >
                  {status === 'detecting' || status === 'locating' ? (
                    <Loader2 className="w-4 h-4 animate-spin text-white" />
                  ) : (
                    <Navigation className="w-4 h-4 text-white" />
                  )}
                  <span>Use My Current Location</span>
                </button>
              )}
            </div>

            {/* Chrome Location Permission Helper & Re-trigger Banner */}
            {showPermissionGuide && (
              <div className="p-4 rounded-xl bg-amber-500/10 border border-amber-500/25 text-xs space-y-2.5 animate-in fade-in duration-200">
                <div className="flex items-start justify-between gap-2">
                  <div className="flex items-center gap-2 font-bold text-amber-900 dark:text-amber-200">
                    <AlertTriangle className="w-4 h-4 text-amber-600 shrink-0" />
                    <span>Location Permission Blocked in Chrome</span>
                  </div>
                  <button
                    type="button"
                    onClick={() => setShowPermissionGuide(false)}
                    className="text-[var(--text-muted)] hover:text-[var(--text)] text-xs font-bold px-1"
                    aria-label="Dismiss guide"
                  >
                    ✕
                  </button>
                </div>

                <div className="text-[12px] text-amber-900 dark:text-amber-200 space-y-1.5 leading-relaxed">
                  <p>Chrome blocked access to your location. To enable location detection:</p>
                  <ol className="list-decimal list-inside space-y-1 pl-1 font-medium">
                    <li>Click the <strong>padlock / site settings icon 🔒 / 🎛️</strong> in your Chrome address bar (to the left of the URL).</li>
                    <li>Toggle <strong>Location</strong> to <strong>Allow</strong>.</li>
                    <li>Click the <strong>Try Detecting Again</strong> button below.</li>
                  </ol>
                </div>

                <div className="flex flex-wrap items-center gap-2 pt-1">
                  <button
                    type="button"
                    onClick={handleDetectLocation}
                    disabled={status === 'detecting' || status === 'locating'}
                    className="h-8 px-3.5 rounded-lg bg-brand-500 hover:bg-brand-600 active:scale-98 text-white text-xs font-bold flex items-center gap-1.5 transition shadow-sm"
                  >
                    {status === 'detecting' || status === 'locating' ? (
                      <Loader2 className="w-3.5 h-3.5 animate-spin text-white" />
                    ) : (
                      <RefreshCw className="w-3.5 h-3.5 text-white" />
                    )}
                    🔄 Try Detecting Again
                  </button>
                  <button
                    type="button"
                    onClick={() => setShowPermissionGuide(false)}
                    className="h-8 px-3 rounded-lg bg-[var(--surface-raised)] border border-[var(--border)] text-xs text-[var(--text)] font-semibold hover:bg-[var(--surface-hover)] transition"
                  >
                    Search Manually Instead
                  </button>
                </div>
              </div>
            )}

            {/* Google Maps Link / Alternative Bar */}
            <div className="flex items-center justify-between pt-1 text-xs">
              <button
                type="button"
                onClick={() => setShowUrlField(!showUrlField)}
                className="text-[var(--brand)] hover:underline flex items-center gap-1 font-medium"
              >
                <LinkIcon className="w-3.5 h-3.5" />
                {showUrlField ? 'Hide Google Maps Link input' : 'Paste Google Maps link / share link'}
              </button>

              {isChangingBase && (
                <button
                  type="button"
                  onClick={() => setIsChangingBase(false)}
                  className="text-xs text-[var(--text-muted)] hover:text-[var(--text)] underline"
                >
                  Cancel Change
                </button>
              )}
            </div>

            {/* Google Maps Short-Link Input Field */}
            {showUrlField && (
              <div className="p-3 rounded-xl bg-[var(--surface-raised)] border border-[var(--border)] space-y-2 animate-in fade-in duration-200">
                <label className="text-xs font-semibold text-[var(--text)]">Google Maps Location Link</label>
                <div className="flex gap-2">
                  <input
                    type="url"
                    value={urlInput}
                    onChange={(e) => setUrlInput(e.target.value)}
                    placeholder="https://maps.app.goo.gl/... or https://google.com/maps/place/..."
                    className="flex-1 h-10 px-3 bg-[var(--surface)] border border-[var(--border)] rounded-lg text-xs text-[var(--text)] focus:ring-2 focus:ring-[var(--brand)]/20 focus:border-[var(--brand)] outline-none"
                  />
                  <button
                    type="button"
                    onClick={handleResolveLink}
                    disabled={isResolvingUrl || !urlInput.trim()}
                    className="h-10 px-4 rounded-lg bg-[var(--brand)] text-white text-xs font-semibold hover:opacity-90 transition disabled:opacity-50 flex items-center gap-1.5 shrink-0"
                  >
                    {isResolvingUrl ? <Loader2 className="w-3.5 h-3.5 animate-spin" /> : <ExternalLink className="w-3.5 h-3.5" />}
                    Resolve
                  </button>
                </div>
                <p className="text-[11px] text-[var(--text-muted)]">
                  Supports mobile share links (maps.app.goo.gl) and full browser share links.
                </p>
              </div>
            )}
          </div>
        )}

        {/* Interactive Google Map Canvas (Real-Time Pin Dragging) */}
        {showMap && isLoaded && !loadError && (
          <div className="space-y-2 pt-2">
            <div
              ref={mapContainerRef}
              className="w-full h-52 sm:h-64 rounded-xl border border-[var(--border)] overflow-hidden shadow-inner bg-slate-100 dark:bg-slate-900"
            />
            <p className="text-[11px] text-[var(--text-muted)] flex items-center gap-1.5">
              <Compass className="w-3.5 h-3.5 text-[var(--brand)] shrink-0" />
              <span>Click anywhere on the map or drag the pin to refine exact pickup location in real-time.</span>
            </p>
          </div>
        )}

        {loadError && (
          <div className="p-4 rounded-xl bg-amber-500/10 border border-amber-500/20 text-xs text-amber-800 dark:text-amber-300 space-y-1.5">
            <div className="flex items-center gap-2 font-bold">
              <AlertTriangle className="w-4 h-4 text-amber-600" />
              <span>Google Maps Notice</span>
            </div>
            <p className="text-[12px] leading-relaxed">
              Interactive map canvas is operating in GPS & manual entry mode. You can click <strong>&quot;Use My Current Location&quot;</strong> to automatically capture GPS coordinates, or enter address details below.
            </p>
          </div>
        )}
      </div>

      {/* ── TIER 2: UNIT & PROPERTY DETAILS (MUTABLE) ───────────────── */}
      <div className="p-5 rounded-2xl border border-[var(--border)] bg-[var(--surface)] shadow-sm space-y-4">
        <div className="flex items-center gap-2 border-b border-[var(--border)] pb-3">
          <Building className="w-4 h-4 text-[var(--brand)]" />
          <h3 className="font-semibold text-sm text-[var(--text)] uppercase tracking-wider">
            Unit & Building Details (Optional / Specifics)
          </h3>
        </div>

        <p className="text-xs text-[var(--text-muted)] -mt-1">
          Add specific apartment, shop, or floor details. Editing unit details does not invalidate your verified location.
        </p>

        <div className="grid grid-cols-1 sm:grid-cols-2 gap-4">
          <div className="space-y-1.5">
            <label className="text-xs font-semibold text-[var(--text)]">Flat / Door / Shop / Floor No.</label>
            <input
              type="text"
              value={unitNumber}
              onChange={(e) => handleUnitDetailChange('unit', e.target.value)}
              placeholder="e.g. Flat 402, 4th Floor"
              disabled={disabled}
              className="w-full h-11 px-4 bg-[var(--surface-raised)] border border-[var(--border)] rounded-xl text-sm text-[var(--text)] focus:ring-2 focus:ring-[var(--brand)]/20 focus:border-[var(--brand)] outline-none transition"
            />
          </div>

          <div className="space-y-1.5">
            <label className="text-xs font-semibold text-[var(--text)]">Building / Apartment / Complex Name</label>
            <input
              type="text"
              value={buildingName}
              onChange={(e) => handleUnitDetailChange('building', e.target.value)}
              placeholder="e.g. Signature Towers"
              disabled={disabled}
              className="w-full h-11 px-4 bg-[var(--surface-raised)] border border-[var(--border)] rounded-xl text-sm text-[var(--text)] focus:ring-2 focus:ring-[var(--brand)]/20 focus:border-[var(--brand)] outline-none transition"
            />
          </div>
        </div>

        {showAddressLine2 && (
          <div className="space-y-1.5">
            <label className="text-xs font-semibold text-[var(--text)]">Nearby Landmark</label>
            <input
              type="text"
              value={landmark}
              onChange={(e) => handleUnitDetailChange('landmark', e.target.value)}
              placeholder="e.g. Opposite Metro Pillar 140, Behind HDFC Bank"
              disabled={disabled}
              className="w-full h-11 px-4 bg-[var(--surface-raised)] border border-[var(--border)] rounded-xl text-sm text-[var(--text)] focus:ring-2 focus:ring-[var(--brand)]/20 focus:border-[var(--brand)] outline-none transition"
            />
          </div>
        )}

        {/* City / State / Pincode Fallback & Edit Grids */}
        <div className="grid grid-cols-1 sm:grid-cols-3 gap-3 pt-2">
          <div className="space-y-1.5">
            <label className="text-xs font-semibold text-[var(--text)]">City *</label>
            <input
              type="text"
              value={value.city || ''}
              onChange={(e) => emitAddressUpdate({ ...value, city: e.target.value })}
              placeholder="e.g. Hyderabad"
              disabled={disabled}
              required
              className="w-full h-10 px-3 bg-[var(--surface-raised)] border border-[var(--border)] rounded-xl text-xs text-[var(--text)] focus:ring-2 focus:ring-[var(--brand)]/20 focus:border-[var(--brand)] outline-none"
            />
          </div>

          <div className="space-y-1.5">
            <label className="text-xs font-semibold text-[var(--text)]">State *</label>
            <input
              type="text"
              value={value.state || ''}
              onChange={(e) => emitAddressUpdate({ ...value, state: e.target.value })}
              placeholder="e.g. Telangana"
              disabled={disabled}
              required
              className="w-full h-10 px-3 bg-[var(--surface-raised)] border border-[var(--border)] rounded-xl text-xs text-[var(--text)] focus:ring-2 focus:ring-[var(--brand)]/20 focus:border-[var(--brand)] outline-none"
            />
          </div>

          <div className="space-y-1.5">
            <label className="text-xs font-semibold text-[var(--text)]">
              Pincode {requirePostalCode && <span className="text-destructive">*</span>}
            </label>
            <input
              type="text"
              value={value.postalCode || ''}
              onChange={(e) => {
                const clean = e.target.value.replace(/\D/g, '').slice(0, 6);
                emitAddressUpdate({ ...value, postalCode: clean });
              }}
              placeholder="e.g. 500081"
              maxLength={6}
              disabled={disabled}
              className="w-full h-10 px-3 bg-[var(--surface-raised)] border border-[var(--border)] rounded-xl text-xs text-[var(--text)] focus:ring-2 focus:ring-[var(--brand)]/20 focus:border-[var(--brand)] outline-none"
            />
          </div>
        </div>
      </div>
    </div>
  );
}
