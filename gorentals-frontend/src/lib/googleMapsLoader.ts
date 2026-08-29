'use client';

import { useState, useEffect } from 'react';

let isLoading = false;
let isLoaded = false;
let loadError: Error | null = null;
const callbacks: ((loaded: boolean, err: Error | null) => void)[] = [];

/**
 * Loads the Google Maps JavaScript API with libraries (places, geometry) as a singleton.
 * Safe for React Server Components and Next.js client-side page transitions.
 */
export function loadGoogleMapsScript(apiKey: string): Promise<typeof google.maps> {
  if (typeof window === 'undefined') {
    return Promise.reject(new Error('Google Maps script can only be loaded in the browser.'));
  }

  if (window.google?.maps?.places) {
    isLoaded = true;
    return Promise.resolve(window.google.maps);
  }

  if (isLoaded && window.google?.maps) {
    return Promise.resolve(window.google.maps);
  }

  return new Promise((resolve, reject) => {
    callbacks.push((loaded, err) => {
      if (loaded && window.google?.maps) {
        resolve(window.google.maps);
      } else {
        reject(err || new Error('Failed to load Google Maps SDK.'));
      }
    });

    if (isLoading) return;

    if (!apiKey) {
      const err = new Error('NEXT_PUBLIC_GOOGLE_MAPS_API_KEY is not configured.');
      loadError = err;
      callbacks.forEach(cb => cb(false, err));
      callbacks.length = 0;
      reject(err);
      return;
    }

    isLoading = true;

    // Check if script tag already exists
    const existingScript = document.querySelector('script[src*="maps.googleapis.com/maps/api/js"]');
    if (existingScript) {
      existingScript.addEventListener('load', () => {
        isLoading = false;
        isLoaded = true;
        callbacks.forEach(cb => cb(true, null));
        callbacks.length = 0;
      });
      existingScript.addEventListener('error', (e) => {
        isLoading = false;
        const err = new Error('Google Maps script tag encountered an error.');
        loadError = err;
        callbacks.forEach(cb => cb(false, err));
        callbacks.length = 0;
      });
      return;
    }

    const script = document.createElement('script');
    script.src = `https://maps.googleapis.com/maps/api/js?key=${apiKey}&libraries=places,geometry&loading=async`;
    script.async = true;
    script.defer = true;

    script.onload = () => {
      isLoading = false;
      isLoaded = true;
      callbacks.forEach(cb => cb(true, null));
      callbacks.length = 0;
    };

    script.onerror = () => {
      isLoading = false;
      const err = new Error('Failed to load Google Maps script from Google CDN.');
      loadError = err;
      callbacks.forEach(cb => cb(false, err));
      callbacks.length = 0;
    };

    document.head.appendChild(script);
  });
}

/**
 * Custom React hook for Google Maps loading state.
 */
export function useGoogleMapsLoader() {
  const [loaded, setLoaded] = useState<boolean>(() => {
    return typeof window !== 'undefined' && Boolean(window.google?.maps?.places);
  });
  const [error, setError] = useState<Error | null>(loadError);

  useEffect(() => {
    if (typeof window === 'undefined') return;

    if (window.google?.maps?.places) {
      setLoaded(true);
      return;
    }

    const apiKey = process.env.NEXT_PUBLIC_GOOGLE_MAPS_API_KEY || '';
    loadGoogleMapsScript(apiKey)
      .then(() => setLoaded(true))
      .catch((err) => setError(err));
  }, []);

  return { isLoaded: loaded, loadError: error };
}
