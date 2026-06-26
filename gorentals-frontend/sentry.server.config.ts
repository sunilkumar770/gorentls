// sentry.server.config.ts
// Sentry server-side configuration for monitoring API routes and Server Actions.

import * as Sentry from "@sentry/nextjs";

const SENTRY_DSN = process.env.NEXT_PUBLIC_SENTRY_DSN || process.env.SENTRY_DSN;

Sentry.init({
  dsn: SENTRY_DSN || "https://placeholder-dsn-key@sentry.io/placeholder-project",
  tracesSampleRate: 1.0,
  debug: false,
  
  beforeSend(event) {
    // ── SECURE PII SCRUBBING ──
    const sensitivePatterns = [
      /password/i,
      /aadhaar/i,
      /pan/i,
      /bank/i,
      /kyc/i,
      /card/i,
      /cvv/i,
      /token/i,
      /secret/i,
    ];

    const scrub = (obj: any): any => {
      if (!obj || typeof obj !== 'object') return obj;
      
      if (Array.isArray(obj)) {
        return obj.map(item => scrub(item));
      }

      const copy: Record<string, any> = {};
      for (const key in obj) {
        if (Object.prototype.hasOwnProperty.call(obj, key)) {
          if (sensitivePatterns.some(pattern => pattern.test(key))) {
            copy[key] = "[SCRUBBED]";
          } else {
            copy[key] = scrub(obj[key]);
          }
        }
      }
      return copy;
    };

    if (event.request) {
      event.request = scrub(event.request);
    }
    if (event.extra) {
      event.extra = scrub(event.extra);
    }
    if (event.breadcrumbs) {
      event.breadcrumbs = event.breadcrumbs.map(breadcrumb => {
        if (breadcrumb.data) {
          breadcrumb.data = scrub(breadcrumb.data);
        }
        return breadcrumb;
      });
    }
    return event;
  },
});
