'use client';

import { useState, useCallback, useEffect, useRef } from 'react';
import { toast } from 'react-hot-toast';
import { logLocationEvent } from '@/lib/locationAnalytics';
import { saveLocationToCache, getCachedLocation } from '@/lib/locationCache';
import type { 
  LocationUiState, 
  NormalizedLocationData, 
  ReverseGeocodeResponse,
  BrowserLocationResult 
} from '@/types/location';

export interface UseLocationDetectionOptions {
  enableHighAccuracy?: boolean;
  timeout?: number;
  maximumAge?: number;
  onSuccess?: (result: NormalizedLocationData) => void;
  onError?: (errorCode: string, message: string) => void;
}

export function useLocationDetection(options: UseLocationDetectionOptions = {}) {
  const {
    enableHighAccuracy = false,
    timeout = 10000,
    maximumAge = 0,
    onSuccess,
    onError,
  } = options;

  const [state, setState] = useState<LocationUiState>('idle');
  const [permissionState, setPermissionState] = useState<'prompt' | 'granted' | 'denied' | 'unknown'>('unknown');
  const [showPermissionGuide, setShowPermissionGuide] = useState(false);
  const [resolvedLocation, setResolvedLocation] = useState<NormalizedLocationData | null>(null);

  // Active Request ID protection against race conditions / stale async responses
  const activeRequestIdRef = useRef<string>('');

  // 1. Reactive Permission Listener with Cleanup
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

  // 2. Core Detect Location Action (Direct User Gesture Activation)
  const detectLocation = useCallback(() => {
    const requestId = crypto.randomUUID();
    activeRequestIdRef.current = requestId;

    logLocationEvent('location_detect_clicked', { requestId, permissionState });

    // Step A: Support validation
    if (typeof window === 'undefined' || !('geolocation' in navigator)) {
      setState('manual_mode');
      logLocationEvent('location_browser_unavailable', { requestId, reason: 'unsupported_browser' });
      toast.error('Geolocation is not supported by your browser. Please enter location manually.');
      onError?.('UNSUPPORTED', 'Geolocation not supported');
      return;
    }

    // Step B: Secure context validation
    if (window.isSecureContext === false) {
      setState('manual_mode');
      logLocationEvent('location_browser_unavailable', { requestId, reason: 'insecure_context' });
      toast.error('Geolocation requires a secure connection (HTTPS or localhost).');
      onError?.('INSECURE_CONTEXT', 'Insecure context');
      return;
    }

    setState('requesting_browser_location');

    // Step C: Geolocation Browser Request
    navigator.geolocation.getCurrentPosition(
      async (pos) => {
        // Stale request guard
        if (activeRequestIdRef.current !== requestId) return;

        const { latitude, longitude, accuracy } = pos.coords;
        logLocationEvent('location_browser_success', { requestId, lat: latitude, lng: longitude, accuracyMeters: accuracy });

        setState('reverse_geocoding');
        logLocationEvent('location_reverse_geocode_started', { requestId });

        try {
          const res = await fetch('/api/location/reverse-geocode', {
            method: 'POST',
            headers: { 'Content-Type': 'application/json' },
            body: JSON.stringify({
              lat: latitude,
              lng: longitude,
              accuracyMeters: accuracy,
              source: 'geolocation',
              requestId,
            }),
          });

          // Stale request guard
          if (activeRequestIdRef.current !== requestId) return;

          const json: ReverseGeocodeResponse = await res.json().catch(() => ({ success: false } as ReverseGeocodeResponse));

          if (!res.ok || !json.success || !json.data) {
            throw new Error(json.error?.message || 'Server reverse geocode failed');
          }

          const data = json.data;
          setResolvedLocation(data);

          // Update State Machine based on confidence level
          if (data.confidence === 'high') {
            setState('resolved_high_confidence');
            logLocationEvent('location_reverse_geocode_success', { requestId, confidence: 'high', resolutionType: data.resolutionType });
            toast.success('Location detected! Please review and confirm.');
          } else if (data.confidence === 'medium') {
            setState('resolved_medium_confidence');
            logLocationEvent('location_reverse_geocode_partial', { requestId, confidence: 'medium', resolutionType: data.resolutionType });
            toast('Approximate location detected. Review details if needed.', { icon: '📍' });
          } else {
            setState('resolved_low_confidence');
            logLocationEvent('location_reverse_geocode_partial', { requestId, confidence: 'low', resolutionType: data.resolutionType });
            toast('Approximate GPS area found. Please refine or enter manually.', { icon: '⚠️' });
          }

          // Cache in local storage
          saveLocationToCache(
            {
              formattedAddress: data.formattedAddress,
              locality: data.locality,
              city: data.city,
              state: data.state,
              postalCode: data.postalCode,
              country: data.country,
              lat: data.lat,
              lng: data.lng,
              placeId: data.placeId,
            },
            'geolocation',
            data.confidence,
            data.resolutionType
          );

          onSuccess?.(data);
        } catch (err: any) {
          if (activeRequestIdRef.current !== requestId) return;
          console.error('[useLocationDetection] Reverse geocode failed:', err);
          setState('manual_mode');
          logLocationEvent('location_reverse_geocode_failed', { requestId, errorMessage: err.message });
          toast.error('Could not resolve street address from coordinates. Please search manually.');
          onError?.('REVERSE_GEOCODE_FAILED', err.message);
        }
      },
      (err) => {
        if (activeRequestIdRef.current !== requestId) return;

        if (err.code === err.PERMISSION_DENIED) {
          setState('permission_blocked');
          setPermissionState('denied');
          setShowPermissionGuide(true);
          logLocationEvent('location_browser_denied', { requestId, errorCode: 'PERMISSION_DENIED' });
          toast.error('Location blocked. Enable it from browser site settings.', { duration: 6000 });
          onError?.('PERMISSION_DENIED', 'Permission denied');
          return;
        }

        if (err.code === err.POSITION_UNAVAILABLE) {
          setState('position_unavailable');
          logLocationEvent('location_browser_unavailable', { requestId, errorCode: 'POSITION_UNAVAILABLE' });
          toast.error("Couldn't determine your location. Select manually.");
          onError?.('POSITION_UNAVAILABLE', 'Position unavailable');
          return;
        }

        if (err.code === err.TIMEOUT) {
          setState('timeout');
          logLocationEvent('location_browser_timeout', { requestId, errorCode: 'TIMEOUT' });
          toast.error('Location request timed out. Select manually or retry.');
          onError?.('TIMEOUT', 'Timeout');
          return;
        }

        setState('failed');
        toast.error('Unable to fetch GPS location. Please select manually.');
        onError?.('UNKNOWN', 'Unknown geolocation error');
      },
      { enableHighAccuracy, timeout, maximumAge }
    );
  }, [enableHighAccuracy, timeout, maximumAge, permissionState, onSuccess, onError]);

  return {
    state,
    setState,
    permissionState,
    showPermissionGuide,
    setShowPermissionGuide,
    resolvedLocation,
    isLoading: state === 'requesting_browser_location' || state === 'reverse_geocoding',
    detectLocation,
    getCachedLocation,
  };
}
