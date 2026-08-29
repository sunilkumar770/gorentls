'use client';

import { useState, useEffect } from 'react';

declare global {
  interface Window {
    gm_authFailure?: () => void;
  }
}

let isLoading = false;
let isLoaded = false;
let loadError: Error | null = null;
const stateListeners = new Set<(loaded: boolean, err: Error | null) => void>();

function notifyListeners() {
  stateListeners.forEach((listener) => {
    try {
      listener(isLoaded, loadError);
    } catch (e) {
      console.error('[GoogleMapsLoader] Listener error:', e);
    }
  });
}

// Global Google Maps authentication & billing error trap
if (typeof window !== 'undefined') {
  const originalAuthFailure = window.gm_authFailure;
  window.gm_authFailure = function () {
    console.warn(
      '[GoogleMapsLoader] Google Maps API Authentication/Billing Failure detected.\n' +
      'Check Google Cloud Console: Ensure Maps JavaScript API, Places API, and Geocoding API are enabled, ' +
      'a valid billing account is linked, and HTTP Referrer restrictions match your domain.'
    );
    isLoaded = false;
    isLoading = false;
    loadError = new Error(
      'Google Maps authentication failed (billing, API activation, or domain restrictions).'
    );
    notifyListeners();
    if (typeof originalAuthFailure === 'function') {
      originalAuthFailure();
    }
  };
}

/**
 * Loads the Google Maps JavaScript API with libraries (places, geometry) as a singleton.
 * Safe for React Server Components and Next.js client-side page transitions.
 */
export function loadGoogleMapsScript(apiKey: string): Promise<typeof google.maps> {
  if (typeof window === 'undefined') {
    return Promise.reject(new Error('Google Maps script can only be loaded in the browser.'));
  }

  if (loadError) {
    return Promise.reject(loadError);
  }

  if (window.google?.maps?.places) {
    isLoaded = true;
    notifyListeners();
    return Promise.resolve(window.google.maps);
  }

  if (isLoaded && window.google?.maps) {
    return Promise.resolve(window.google.maps);
  }

  return new Promise((resolve, reject) => {
    if (!apiKey) {
      const err = new Error('NEXT_PUBLIC_GOOGLE_MAPS_API_KEY is not configured.');
      loadError = err;
      notifyListeners();
      reject(err);
      return;
    }

    // Check if script tag already exists
    const existingScript = document.querySelector('script[src*="maps.googleapis.com/maps/api/js"]');
    if (existingScript) {
      if (window.google?.maps?.places) {
        isLoaded = true;
        isLoading = false;
        notifyListeners();
        resolve(window.google.maps);
        return;
      }

      existingScript.addEventListener('load', () => {
        isLoading = false;
        isLoaded = true;
        notifyListeners();
        if (window.google?.maps) {
          resolve(window.google.maps);
        } else {
          reject(new Error('Google Maps loaded without window.google.maps object.'));
        }
      });
      existingScript.addEventListener('error', () => {
        isLoading = false;
        const err = new Error('Google Maps script tag encountered a network or loading error.');
        loadError = err;
        notifyListeners();
        reject(err);
      });
      return;
    }

    if (isLoading) return;
    isLoading = true;

    const script = document.createElement('script');
    script.src = `https://maps.googleapis.com/maps/api/js?key=${apiKey}&libraries=places,geometry&loading=async`;
    script.async = true;
    script.defer = true;

    script.onload = () => {
      isLoading = false;
      isLoaded = true;
      notifyListeners();
      if (window.google?.maps) {
        resolve(window.google.maps);
      } else {
        reject(new Error('Google Maps loaded without window.google.maps object.'));
      }
    };

    script.onerror = () => {
      isLoading = false;
      const err = new Error('Failed to load Google Maps script from Google CDN.');
      loadError = err;
      notifyListeners();
      reject(err);
    };

    document.head.appendChild(script);
  });
}

/**
 * Custom React hook for Google Maps loading state with reactive auth-failure support.
 */
export function useGoogleMapsLoader() {
  const [loaded, setLoaded] = useState<boolean>(() => {
    return typeof window !== 'undefined' && Boolean(window.google?.maps?.places) && !loadError;
  });
  const [error, setError] = useState<Error | null>(loadError);

  useEffect(() => {
    if (typeof window === 'undefined') return;

    const listener = (newLoaded: boolean, newError: Error | null) => {
      setLoaded(newLoaded);
      setError(newError);
    };

    stateListeners.add(listener);

    if (window.google?.maps?.places && !loadError) {
      setLoaded(true);
    } else {
      const apiKey = process.env.NEXT_PUBLIC_GOOGLE_MAPS_API_KEY || '';
      loadGoogleMapsScript(apiKey)
        .then(() => {
          if (!loadError) setLoaded(true);
        })
        .catch((err) => {
          setError(err);
        });
    }

    return () => {
      stateListeners.delete(listener);
    };
  }, []);

  return { isLoaded: loaded, loadError: error };
}
