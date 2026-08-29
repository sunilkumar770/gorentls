/**
 * src/lib/locationAnalytics.ts
 * Enterprise-grade location observability and analytics hub for GoRentls.
 */

import { trackEvent } from './analytics';
import type { LocationConfidence, ResolutionType } from '@/types/location';

export type LocationAnalyticsEvent =
  | 'location_permission_checked'
  | 'location_detect_clicked'
  | 'location_browser_request_initiated'
  | 'location_browser_success'
  | 'location_browser_denied'
  | 'location_browser_timeout'
  | 'location_browser_unavailable'
  | 'location_reverse_geocode_started'
  | 'location_reverse_geocode_success'
  | 'location_reverse_geocode_partial'
  | 'location_reverse_geocode_failed'
  | 'location_manual_search_opened'
  | 'location_manual_search_selected'
  | 'location_maps_link_pasted'
  | 'location_pin_refined'
  | 'location_confirmed'
  | 'location_saved_to_profile';

export interface LocationTelemetryMetadata {
  requestId?: string;
  lat?: number;
  lng?: number;
  accuracyMeters?: number | null;
  provider?: string;
  confidence?: LocationConfidence;
  resolutionType?: ResolutionType;
  durationMs?: number;
  errorCode?: string;
  errorMessage?: string;
  permissionState?: string;
  source?: string;
  route?: string;
  [key: string]: any;
}

export function logLocationEvent(
  event: LocationAnalyticsEvent,
  metadata: LocationTelemetryMetadata = {}
) {
  if (typeof window === 'undefined') return;

  const enrichedMeta = {
    ...metadata,
    timestamp: new Date().toISOString(),
    route: metadata.route || window.location.pathname,
    hostname: window.location.hostname,
    userAgent: navigator.userAgent,
    isSecureContext: window.isSecureContext,
  };

  if (process.env.NODE_ENV === 'development') {
    console.log(`[LocationTelemetry] ${event}`, enrichedMeta);
  }

  // 1. Dispatch custom event to Google Analytics / Clarity / Meta Pixel
  try {
    trackEvent('search', {
      eventCategory: 'geolocation',
      locationEvent: event,
      ...enrichedMeta,
    });
  } catch {}

  // 2. Report to Sentry if available
  try {
    const win = window as any;
    if (win.Sentry) {
      win.Sentry.addBreadcrumb({
        category: 'geolocation',
        message: event,
        level: event.includes('failed') || event.includes('denied') ? 'warning' : 'info',
        data: enrichedMeta,
      });

      if (event === 'location_reverse_geocode_failed' || event === 'location_browser_denied') {
        win.Sentry.captureMessage?.(`Geolocation Failure: ${event}`, {
          level: 'warning',
          extra: enrichedMeta,
        });
      }
    }
  } catch {}
}
