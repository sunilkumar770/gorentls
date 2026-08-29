'use client';

import { useState, useCallback, useEffect } from 'react';
import { toast } from 'react-hot-toast';
import { reverseGeocodeCoordinates, type GeocodingResult, type GeolocationErrorState } from '@/lib/reverseGeocode';

export type DetectionStatus = 'idle' | 'detecting' | 'locating' | 'success' | 'error';

export interface UseLocationDetectionOptions {
  enableHighAccuracy?: boolean;
  timeout?: number;
  maximumAge?: number;
  onSuccess?: (result: GeocodingResult) => void;
  onError?: (error: GeolocationErrorState) => void;
}

export function useLocationDetection(options: UseLocationDetectionOptions = {}) {
  const {
    enableHighAccuracy = true,
    timeout = 10000,
    maximumAge = 0,
    onSuccess,
    onError,
  } = options;

  const [status, setStatus] = useState<DetectionStatus>('idle');
  const [permissionState, setPermissionState] = useState<'prompt' | 'granted' | 'denied' | 'unknown'>('unknown');
  const [showPermissionGuide, setShowPermissionGuide] = useState(false);
  const [lastResult, setLastResult] = useState<GeocodingResult | null>(null);

  // Monitor Chrome/browser permissions reactively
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
  }, []);

  const detectLocation = useCallback(() => {
    if (typeof window === 'undefined' || !navigator.geolocation) {
      const err: GeolocationErrorState = {
        code: 0,
        message: 'Geolocation is not supported by your browser.',
        isPermissionDenied: false,
        isPositionUnavailable: true,
        isTimeout: false,
        isInsecureContext: false,
      };
      setStatus('error');
      toast.error(err.message);
      onError?.(err);
      return;
    }

    if (window.isSecureContext === false) {
      const err: GeolocationErrorState = {
        code: 0,
        message: 'Geolocation requires a secure connection (HTTPS or localhost).',
        isPermissionDenied: false,
        isPositionUnavailable: true,
        isTimeout: false,
        isInsecureContext: true,
      };
      setStatus('error');
      toast.error(err.message);
      onError?.(err);
      return;
    }

    setStatus('detecting');

    const handleSuccess = async (pos: GeolocationPosition) => {
      setStatus('locating');
      setShowPermissionGuide(false);
      const { latitude, longitude, accuracy } = pos.coords;

      try {
        const result = await reverseGeocodeCoordinates(latitude, longitude, 'geolocation', accuracy);
        setLastResult(result);
        setStatus('success');
        toast.success('Location detected and address populated!');
        onSuccess?.(result);
      } catch (err: any) {
        console.error('[useLocationDetection] Reverse geocoding failed:', err);
        setStatus('error');
        toast.error('Coordinates captured, but address resolution failed. Please verify fields.');
      }
    };

    const handleFailure = (err: GeolocationPositionError, isRetry = false) => {
      const errorState: GeolocationErrorState = {
        code: err.code,
        message: err.message,
        isPermissionDenied: err.code === err.PERMISSION_DENIED,
        isPositionUnavailable: err.code === err.POSITION_UNAVAILABLE,
        isTimeout: err.code === err.TIMEOUT,
        isInsecureContext: false,
      };

      if (errorState.isPermissionDenied) {
        setStatus('error');
        setPermissionState('denied');
        setShowPermissionGuide(true);
        toast.error('Location permission denied in Chrome. Please allow access in browser site settings.');
        onError?.(errorState);
        return;
      }

      // Retry standard accuracy if high-accuracy timed out on desktop Wi-Fi
      if (!isRetry && (errorState.isTimeout || errorState.isPositionUnavailable)) {
        console.warn('[useLocationDetection] High accuracy timed out, retrying with standard accuracy...');
        navigator.geolocation.getCurrentPosition(
          handleSuccess,
          (retryErr) => handleFailure(retryErr, true),
          { enableHighAccuracy: false, timeout: 10000, maximumAge: 60000 }
        );
        return;
      }

      setStatus('error');
      toast.error('Unable to fetch GPS location. Please search manually.');
      onError?.(errorState);
    };

    // Synchronous direct user gesture activation
    navigator.geolocation.getCurrentPosition(
      handleSuccess,
      (err) => handleFailure(err, false),
      { enableHighAccuracy, timeout, maximumAge }
    );
  }, [enableHighAccuracy, timeout, maximumAge, onSuccess, onError]);

  return {
    status,
    isLoading: status === 'detecting' || status === 'locating',
    permissionState,
    showPermissionGuide,
    setShowPermissionGuide,
    lastResult,
    detectLocation,
  };
}
