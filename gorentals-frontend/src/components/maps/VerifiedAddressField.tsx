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
import { logLocationEvent } from '@/lib/locationAnalytics';
import { saveLocationToCache, getCachedLocation } from '@/lib/locationCache';
import type { VerifiedAddress, VerifiedBaseLocation, AddressSource, AddressTrustLevel } from '@/types';
import type { 
  LocationUiState, 
  NormalizedLocationData, 
  ReverseGeocodeResponse,
  LocationConfidence,
  ResolutionType 
} from '@/types/location';
import { cn } from '@/lib/utils';

export interface VerifiedAddressFieldProps {
  value: Partial<VerifiedAddress>;
  onChange: (address: VerifiedAddress) => void;
  showAddressLine2?: boolean;
  showBuildingDetails?: boolean;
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
  showBuildingDetails = false,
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

  // ── 1. Finite State Machine ───────────────────────────────────────
  const [state, setState] = useState<LocationUiState>(() => {
    if (value.isVerified && value.trustLevel === 'HIGH_TRUST') return 'saved';
    if (value.isVerified && value.trustLevel === 'MODERATE_TRUST') return 'saved';
    if (value.addressLine) return 'manual_mode';
    return 'idle';
  });

  // Geolocation Permission & Preview State
  const [permissionState, setPermissionState] = useState<'prompt' | 'granted' | 'denied' | 'unknown'>('unknown');
  const [showPermissionGuide, setShowPermissionGuide] = useState(false);
  const [pendingLocation, setPendingLocation] = useState<NormalizedLocationData | null>(null);

  // Active Request ID protection against stale async responses
  const activeRequestIdRef = useRef<string>('');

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
  const unitNumberInputRef = useRef<HTMLInputElement>(null);
  const isUserTypingRef = useRef(false);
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

    setState('saving');
    setShowSuggestions(false);
    setSearchInput(prediction.description);
    logLocationEvent('location_manual_search_selected', { placeId: prediction.place_id });

    placesServiceRef.current.getDetails(
      {
        placeId: prediction.place_id,
        fields: ['address_components', 'geometry', 'formatted_address', 'name', 'place_id'],
        sessionToken: sessionTokenRef.current || undefined,
      },
      (place, detailStatus) => {
        if (detailStatus !== window.google.maps.places.PlacesServiceStatus.OK || !place?.geometry?.location) {
          toast.error('Could not fetch place coordinates.');
          setState('manual_mode');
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
        setState('saved');

        emitAddressUpdate(baseLoc);
        updateMapCenter(lat, lng);
        toast.success('Location verified and filled!');
      }
    );
  };

  // ── 3. Map View Management ────────────────────────────────────────
  const updateMapCenter = useCallback((lat: number, lng: number) => {
    if (mapRef.current) {
      const pos = { lat, lng };
      mapRef.current.panTo(pos);
      mapRef.current.setZoom(18); // Level 18 for Rapido/Swiggy-style Building View
      if (markerRef.current) {
        markerRef.current.setPosition(pos);
      }
    }
  }, []);

  // ── 4. Backend Gateway Reverse Geocoding Caller ───────────────────
  const executeBackendReverseGeocode = useCallback(async (
    lat: number,
    lng: number,
    accuracy: number | null,
    source: AddressSource = 'geolocation'
  ) => {
    const requestId = crypto.randomUUID();
    activeRequestIdRef.current = requestId;
    setState('reverse_geocoding');
    logLocationEvent('location_reverse_geocode_started', { requestId, lat, lng });

    try {
      const res = await fetch('/api/location/reverse-geocode', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({
          lat,
          lng,
          accuracyMeters: accuracy,
          source,
          requestId,
        }),
      });

      if (activeRequestIdRef.current !== requestId) return;

      const json: ReverseGeocodeResponse = await res.json().catch(() => ({ success: false } as ReverseGeocodeResponse));

      if (!res.ok || !json.success || !json.data) {
        throw new Error(json.error?.message || 'Server reverse geocode failed');
      }

      const data = json.data;
      setPendingLocation(data);
      updateMapCenter(lat, lng);

      const baseLoc: VerifiedBaseLocation = {
        placeId: data.placeId || '',
        formattedAddress: data.formattedAddress,
        locality: data.locality,
        city: data.city,
        state: data.state,
        postalCode: data.postalCode,
        country: data.country,
        lat: data.lat,
        lng: data.lng,
        accuracyMeters: data.accuracyMeters,
        source,
        trustLevel: data.confidence === 'high' ? 'HIGH_TRUST' : 'MODERATE_TRUST',
        isVerified: true,
        verifiedAt: new Date().toISOString(),
      };

      if (data.confidence === 'high') {
        setState('resolved_high_confidence');
        emitAddressUpdate(baseLoc);
        logLocationEvent('location_reverse_geocode_success', { requestId, confidence: 'high', resolutionType: data.resolutionType });
        toast.success('High-precision location verified!');
      } else if (data.confidence === 'medium') {
        setState('resolved_medium_confidence');
        emitAddressUpdate(baseLoc);
        logLocationEvent('location_reverse_geocode_partial', { requestId, confidence: 'medium', resolutionType: data.resolutionType });
        toast('Approximate area detected. Review details before saving.', { icon: '📍' });
      } else {
        setState('resolved_low_confidence');
        logLocationEvent('location_reverse_geocode_partial', { requestId, confidence: 'low', resolutionType: data.resolutionType });
        toast('Approximate GPS area found. Please refine or enter manually.', { icon: '⚠️' });
      }

      // DETERMINISTIC FOCUS: Trigger focus immediately upon network fulfillment,
      // provided the user is not currently typing in the input.
      if (!isUserTypingRef.current && unitNumberInputRef.current) {
        unitNumberInputRef.current.focus();
      }
    } catch (err: any) {
      if (activeRequestIdRef.current !== requestId) return;
      console.error('[VerifiedAddressField] Reverse geocode error:', err);
      setState('manual_mode');
      logLocationEvent('location_reverse_geocode_failed', { requestId, errorMessage: err.message });
      toast.error('Unable to auto-resolve address details. Please verify fields manually.');
    }
  }, [updateMapCenter, emitAddressUpdate]);

  // ── 5. Real-Time Detect Location Handler (Direct User Gesture) ────
  const handleDetectLocation = useCallback(() => {
    const requestId = crypto.randomUUID();
    activeRequestIdRef.current = requestId;

    const isIframe = typeof window !== 'undefined' ? window.self !== window.top : false;
    const hostname = typeof window !== 'undefined' ? window.location.hostname : '';
    const isSecureContext = typeof window !== 'undefined' ? window.isSecureContext : false;

    logLocationEvent('location_detect_clicked', {
      requestId,
      permissionState,
      clickReceived: true,
      hostname,
      isSecureContext,
      isIframe,
    });

    if (typeof window === 'undefined' || !('geolocation' in navigator)) {
      logLocationEvent('location_browser_unavailable', { requestId, reason: 'unsupported', hostname, isSecureContext });
      toast.error('Geolocation is not supported by your browser. Please select location manually.');
      setState('manual_mode');
      return;
    }

    if (isSecureContext === false) {
      logLocationEvent('location_browser_unavailable', { requestId, reason: 'insecure_context', hostname, isSecureContext });
      toast.error('Location detection requires a secure connection (HTTPS or localhost).');
      setState('manual_mode');
      return;
    }

    setState('requesting_browser_permission');

    logLocationEvent('location_browser_request_initiated', {
      requestId,
      getCurrentPositionInvoked: true,
      permissionState,
      hostname,
      isSecureContext,
      isIframe,
    });

    // Call getCurrentPosition directly and synchronously in click event stack
    navigator.geolocation.getCurrentPosition(
      (position) => {
        if (activeRequestIdRef.current !== requestId) return;

        setState('resolving_address');
        const lat = position.coords.latitude;
        const lng = position.coords.longitude;
        const accuracy = position.coords.accuracy;

        logLocationEvent('location_browser_success', { requestId, lat, lng, accuracyMeters: accuracy, hostname });
        executeBackendReverseGeocode(lat, lng, accuracy, 'geolocation');
      },
      (error) => {
        if (activeRequestIdRef.current !== requestId) return;

        if (error.code === error.PERMISSION_DENIED) {
          setState('permission_blocked');
          setPermissionState('denied');
          setShowPermissionGuide(true);
          logLocationEvent('location_browser_denied', { requestId, errorCode: 'PERMISSION_DENIED', hostname });
          toast.error('Location blocked. Enable it from browser site settings.', { duration: 6000 });
          return;
        }

        if (error.code === error.POSITION_UNAVAILABLE) {
          setState('position_unavailable');
          logLocationEvent('location_browser_unavailable', { requestId, errorCode: 'POSITION_UNAVAILABLE', hostname });
          toast.error("Couldn't determine your location. Select manually.");
          return;
        }

        if (error.code === error.TIMEOUT) {
          setState('timeout');
          logLocationEvent('location_browser_timeout', { requestId, errorCode: 'TIMEOUT', hostname });
          toast.error('Location request timed out. Select manually or retry.');
          return;
        }

        setState('failed');
        toast.error('Unable to fetch GPS location. Please select manually.');
      },
      { enableHighAccuracy: true, timeout: 10000, maximumAge: 0 }
    );
  }, [permissionState, executeBackendReverseGeocode]);

  // Reactive Permission Listener with teardown
  useEffect(() => {
    if (typeof navigator === 'undefined' || !navigator.permissions?.query) return;
    let permissionStatus: PermissionStatus | null = null;

    navigator.permissions
      .query({ name: 'geolocation' as PermissionName })
      .then((statusObj) => {
        permissionStatus = statusObj;
        setPermissionState(statusObj.state);
        logLocationEvent('location_permission_checked', { permissionState: statusObj.state });

        statusObj.onchange = () => {
          setPermissionState(statusObj.state);
          logLocationEvent('location_permission_checked', { permissionState: statusObj.state, triggeredBy: 'onchange' });
          if (statusObj.state === 'granted' || statusObj.state === 'prompt') {
            setShowPermissionGuide(false);
            setState('idle');
          } else if (statusObj.state === 'denied') {
            setPermissionState('denied');
            setShowPermissionGuide(true);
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
  }, []);

  // ── 6. Confirmation-First Handler ─────────────────────────────────
  const handleConfirmLocation = () => {
    if (!pendingLocation) return;

    const baseLoc: VerifiedBaseLocation = {
      placeId: pendingLocation.placeId || '',
      formattedAddress: pendingLocation.formattedAddress,
      locality: pendingLocation.locality,
      city: pendingLocation.city,
      state: pendingLocation.state,
      postalCode: pendingLocation.postalCode,
      country: pendingLocation.country,
      lat: pendingLocation.lat,
      lng: pendingLocation.lng,
      accuracyMeters: pendingLocation.accuracyMeters,
      source: 'geolocation',
      trustLevel: pendingLocation.confidence === 'high' ? 'HIGH_TRUST' : 'MODERATE_TRUST',
      isVerified: true,
      verifiedAt: new Date().toISOString(),
    };

    setIsChangingBase(false);
    setSearchInput(baseLoc.formattedAddress);
    setState('saved');
    setPendingLocation(null);
    emitAddressUpdate(baseLoc);
    logLocationEvent('location_confirmed', { confidence: pendingLocation.confidence });
    toast.success('Location confirmed and saved to store profile!');
  };

  // ── 6. Short-Link / Google Maps Link Resolver ─────────────────────
  const handleResolveLink = async () => {
    if (!urlInput.trim()) {
      toast.error('Please enter a Google Maps link.');
      return;
    }

    try {
      setIsResolvingUrl(true);
      setState('saving');
      logLocationEvent('location_maps_link_pasted');

      const res = await fetch('/api/maps/resolve-link', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ url: urlInput.trim() }),
      });

      const data = await res.json().catch(() => ({}));

      if (!res.ok || !data.success) {
        toast.error(data.error || 'Could not parse coordinates from this Google Maps link.');
        setState('manual_mode');
        return;
      }

      const base = data.baseLocation as VerifiedBaseLocation;
      setIsChangingBase(false);
      setShowUrlField(false);
      setUrlInput('');
      setSearchInput(base.formattedAddress);
      setState('saved');

      emitAddressUpdate(base);
      updateMapCenter(base.lat, base.lng);
      toast.success('Google Maps location link successfully resolved!');
    } catch (err) {
      console.error('Resolve link error:', err);
      toast.error('Network error resolving Google Maps link.');
      setState('manual_mode');
    } finally {
      setIsResolvingUrl(false);
    }
  };

  // ── 7. Manual Input Search Handler ────────────────────────────────
  const handleSearchInputChange = (e: React.ChangeEvent<HTMLInputElement>) => {
    const text = e.target.value;
    setSearchInput(text);

    if (!isLoaded || loadError) {
      emitAddressUpdate({
        placeId: value.placeId,
        formattedAddress: text,
        locality: value.locality,
        city: value.city,
        state: value.state,
        postalCode: value.postalCode,
        country: value.country || 'India',
        lat: value.lat,
        lng: value.lng,
        source: 'manual',
        trustLevel: 'UNVERIFIED',
        isVerified: false,
      });
      return;
    }
    // Triggers autocomplete predictions
  };

  const hasVerifiedBase = Boolean(value.isVerified && value.lat && value.lng);
  const isLoading = state === 'requesting_browser_permission' || 
                    state === 'requesting_browser_location' || 
                    state === 'resolving_address' || 
                    state === 'reverse_geocoding' || 
                    state === 'saving';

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
            {isLoading && (
              <span className="inline-flex items-center gap-1.5 px-3 py-1 rounded-full text-xs font-bold bg-blue-500/10 text-blue-600 border border-blue-500/20 animate-pulse">
                <Loader2 className="w-3.5 h-3.5 animate-spin" />
                {state === 'requesting_browser_permission' || state === 'requesting_browser_location' ? 'Detecting GPS…' : 'Resolving Address…'}
              </span>
            )}

            {hasVerifiedBase && !isLoading && (
              <span className="inline-flex items-center gap-1.5 px-3 py-1 rounded-full text-xs font-bold bg-emerald-500/10 text-emerald-600 border border-emerald-500/20">
                <CheckCircle2 className="w-3.5 h-3.5" />
                Verified ✓
              </span>
            )}

            {state === 'permission_blocked' && (
              <span className="inline-flex items-center gap-1.5 px-3 py-1 rounded-full text-xs font-bold bg-rose-500/10 text-rose-600 border border-rose-500/20">
                <XCircle className="w-3.5 h-3.5" />
                Permission Denied
              </span>
            )}

            {!hasVerifiedBase && !isLoading && state !== 'permission_blocked' && (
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

        {/* ── CONFIRMATION PREVIEW CARD ──────────────────────────────── */}
        {(state === 'resolved_high_confidence' || state === 'resolved_medium_confidence' || state === 'resolved_low_confidence') && pendingLocation && (
          <div className="p-4 rounded-2xl border border-brand-500/30 bg-brand-500/5 space-y-3 animate-in fade-in zoom-in-95 duration-200">
            <div className="flex items-center justify-between">
              <div className="flex items-center gap-2">
                <span className={cn(
                  "px-2.5 py-0.5 rounded-full text-xs font-bold uppercase tracking-wider",
                  state === 'resolved_high_confidence' ? "bg-emerald-500/10 text-emerald-600 border border-emerald-500/20" :
                  state === 'resolved_medium_confidence' ? "bg-amber-500/10 text-amber-600 border border-amber-500/20" :
                  "bg-slate-500/10 text-slate-600 border border-slate-500/20"
                )}>
                  {state === 'resolved_high_confidence' ? 'High Precision GPS' :
                   state === 'resolved_medium_confidence' ? 'Approximate Area' : 'Approximate GPS'}
                </span>
                <span className="text-xs text-[var(--text-muted)]">
                  {pendingLocation.provider === 'google' ? 'Google Maps Verified' : 'OpenStreetMap Fallback (Coarse)'}
                </span>
              </div>
            </div>

            <div className="space-y-1">
              <p className="text-sm font-bold text-[var(--text)]">
                {state === 'resolved_high_confidence' ? 'Detected your location. Please confirm:' :
                 state === 'resolved_medium_confidence' ? 'Detected an approximate area. Review and edit if needed:' :
                 'We could only detect your approximate GPS area. Please refine manually:'}
              </p>
              <p className="text-xs text-[var(--text-secondary)] font-medium leading-relaxed">
                {pendingLocation.formattedAddress}
              </p>
            </div>

            <div className="flex flex-wrap items-center gap-2 pt-1">
              <button
                type="button"
                onClick={handleConfirmLocation}
                className="h-9 px-4 rounded-xl bg-brand-500 hover:bg-brand-600 active:scale-98 text-white text-xs font-bold flex items-center gap-1.5 transition shadow-sm"
              >
                <CheckCircle2 className="w-4 h-4 text-white" />
                Confirm Location
              </button>
              <button
                type="button"
                onClick={() => { setState('manual_mode'); setIsChangingBase(true); }}
                className="h-9 px-4 rounded-xl bg-[var(--surface-raised)] border border-[var(--border)] text-xs text-[var(--text)] font-semibold hover:bg-[var(--surface-hover)] transition flex items-center gap-1.5"
              >
                <Edit3 className="w-3.5 h-3.5" />
                Edit / Search Manually
              </button>
            </div>
          </div>
        )}

        {/* Selected Base Location Display Card */}
        {hasVerifiedBase && !isChangingBase && state !== 'resolved_high_confidence' && state !== 'resolved_medium_confidence' && state !== 'resolved_low_confidence' && (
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
              disabled={disabled || isLoading}
              className="h-10 px-4 rounded-xl bg-brand-500 hover:bg-brand-600 active:scale-98 text-white text-xs font-bold flex items-center gap-2 transition shadow-sm disabled:opacity-60"
              title="Re-detect current location and update address"
            >
              {isLoading ? (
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
                  <div className="absolute left-0 right-0 top-full mt-1 bg-surface-raised bg-[var(--surface)] border border-[var(--border)] rounded-xl shadow-xl z-50 max-h-60 overflow-y-auto divide-y divide-[var(--border)] animate-in fade-in zoom-in-95 duration-150">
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
                  disabled={disabled || isLoading}
                  aria-busy={isLoading}
                  className="h-11 px-4 rounded-xl bg-brand-500 hover:bg-brand-600 active:scale-98 text-white text-sm font-bold flex items-center justify-center gap-2 shrink-0 transition shadow-sm disabled:opacity-75 disabled:cursor-not-allowed"
                  title="Use GPS to pinpoint your current location"
                >
                  {isLoading ? (
                    <Loader2 className="w-4 h-4 animate-spin text-white" />
                  ) : (
                    <Navigation className="w-4 h-4 text-white" />
                  )}
                  <span>
                    {state === 'requesting_browser_permission' || state === 'requesting_browser_location'
                      ? 'Requesting location...'
                      : state === 'resolving_address' || state === 'reverse_geocoding'
                      ? 'Resolving address...'
                      : 'Use My Current Location'}
                  </span>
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
                    className="text-[var(--text-muted)] hover:text-[var(--text)] text-xs font-bold min-w-[44px] min-h-[44px] flex items-center justify-center -mr-2"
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
                    disabled={isLoading}
                    className="min-h-[44px] px-3.5 rounded-lg bg-brand-500 hover:bg-brand-600 active:scale-98 text-white text-xs font-bold flex items-center gap-1.5 transition shadow-sm"
                  >
                    {isLoading ? (
                      <Loader2 className="w-3.5 h-3.5 animate-spin text-white" />
                    ) : (
                      <RefreshCw className="w-3.5 h-3.5 text-white" />
                    )}
                    🔄 Try Detecting Again
                  </button>
                  <button
                    type="button"
                    onClick={() => setShowPermissionGuide(false)}
                    className="min-h-[44px] px-3 rounded-lg bg-[var(--surface-raised)] border border-[var(--border)] text-xs text-[var(--text)] font-semibold hover:bg-[var(--surface-hover)] transition flex items-center"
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
                className="text-[var(--brand)] hover:underline flex items-center gap-1 font-medium min-h-[44px] py-2"
              >
                <LinkIcon className="w-3.5 h-3.5" />
                {showUrlField ? 'Hide Google Maps Link input' : 'Paste Google Maps link / share link'}
              </button>

              {isChangingBase && (
                <button
                  type="button"
                  onClick={() => setIsChangingBase(false)}
                  className="text-xs text-[var(--text-muted)] hover:text-[var(--text)] underline min-h-[44px] py-2 flex items-center"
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
                <p className="text-xs text-[var(--text-muted)]">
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
            <p className="text-xs text-[var(--text-muted)] flex items-center gap-1.5">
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
        {showBuildingDetails && (
          <>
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
                  ref={unitNumberInputRef}
                  type="text"
                  value={unitNumber}
                  onFocus={() => { isUserTypingRef.current = true; }}
                  onBlur={() => { isUserTypingRef.current = false; }}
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
          </>
        )}

        {!showBuildingDetails && (
          <div className="flex items-center gap-2 border-b border-[var(--border)] pb-3">
            <MapPin className="w-4 h-4 text-[var(--brand)]" />
            <h3 className="font-semibold text-sm text-[var(--text)] uppercase tracking-wider">
              City, State & Pincode
            </h3>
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
