// src/lib/analytics.ts - Client-side Marketing & Conversion Tracking Hub
'use client';

// Types for third-party analytics scripts
declare global {
  interface Window {
    gtag?: (...args: any[]) => void;
    dataLayer?: any[];
    clarity?: (...args: any[]) => void;
    fbq?: (...args: any[]) => void;
  }
}

const isProd = process.env.NODE_ENV === 'production';

// Analytics tracking identifiers
export const ANALYTICS_IDS = {
  GA4: process.env.NEXT_PUBLIC_GA4_MEASUREMENT_ID || '',
  CLARITY: process.env.NEXT_PUBLIC_CLARITY_PROJECT_ID || '',
  META_PIXEL: process.env.NEXT_PUBLIC_META_PIXEL_ID || '',
};

/**
 * Initialize tracking scripts in the DOM (Google Analytics, Clarity, Meta Pixel)
 * Call this in your root layout component under an active useEffect hook.
 */
export function initAnalytics() {
  if (typeof window === 'undefined') return;

  // 1. Google Analytics 4 (GA4) setup
  if (ANALYTICS_IDS.GA4) {
    const gaScript = document.createElement('script');
    gaScript.src = `https://www.googletagmanager.com/gtag/js?id=${ANALYTICS_IDS.GA4}`;
    gaScript.async = true;
    document.head.appendChild(gaScript);

    window.dataLayer = window.dataLayer || [];
    window.gtag = function gtag() {
      // eslint-disable-next-line prefer-rest-params
      window.dataLayer?.push(arguments);
    };
    window.gtag('js', new Date());
    window.gtag('config', ANALYTICS_IDS.GA4, {
      page_path: window.location.pathname,
    });
  }

  // 2. Microsoft Clarity setup
  if (ANALYTICS_IDS.CLARITY) {
    const win = window as any;
    win.clarity = win.clarity || function () {
      (win.clarity.q = win.clarity.q || []).push(arguments);
    };
    const script = document.createElement('script');
    script.async = true;
    script.src = `https://www.clarity.ms/tag/${ANALYTICS_IDS.CLARITY}`;
    const firstScript = document.getElementsByTagName('script')[0];
    if (firstScript && firstScript.parentNode) {
      firstScript.parentNode.insertBefore(script, firstScript);
    } else {
      document.head.appendChild(script);
    }
  }

  // 3. Meta Pixel (Facebook Pixel) setup
  if (ANALYTICS_IDS.META_PIXEL) {
    const win = window as any;
    if (!win.fbq) {
      const fbq = function () {
        if ((fbq as any).callMethod) {
          (fbq as any).callMethod.apply(fbq, arguments);
        } else {
          (fbq as any).queue.push(arguments);
        }
      };
      (fbq as any).push = fbq;
      (fbq as any).loaded = true;
      (fbq as any).version = '2.0';
      (fbq as any).queue = [];
      win.fbq = fbq;
    }
    win._fbq = win.fbq;

    const script = document.createElement('script');
    script.async = true;
    script.src = 'https://connect.facebook.net/en_US/fbevents.js';
    const firstScript = document.getElementsByTagName('script')[0];
    if (firstScript && firstScript.parentNode) {
      firstScript.parentNode.insertBefore(script, firstScript);
    } else {
      document.head.appendChild(script);
    }

    win.fbq('init', ANALYTICS_IDS.META_PIXEL);
    win.fbq('track', 'PageView');
  }

  if (!isProd) {
    console.log('[Analytics Hub] Initialized client tracking tools:', {
      hasGA4: !!ANALYTICS_IDS.GA4,
      hasClarity: !!ANALYTICS_IDS.CLARITY,
      hasPixel: !!ANALYTICS_IDS.META_PIXEL,
    });
  }
}

/**
 * Log page views across all configured analytics tools.
 * Call this inside Next.js page change router hooks.
 */
export function trackPageView(url: string) {
  if (typeof window === 'undefined') return;

  // Track GA4 PageView
  if (window.gtag && ANALYTICS_IDS.GA4) {
    window.gtag('config', ANALYTICS_IDS.GA4, {
      page_path: url,
    });
  }

  // Track Meta Pixel PageView
  if (window.fbq && ANALYTICS_IDS.META_PIXEL) {
    window.fbq('track', 'PageView');
  }

  if (!isProd) {
    console.log(`[Analytics Hub] PageView logged: ${url}`);
  }
}

/**
 * Dispatch custom tracking events to GA4, Microsoft Clarity, and Meta Pixel.
 */
export function trackEvent(
  eventName:
    | 'search'
    | 'signup'
    | 'listing_creation'
    | 'booking_intent'
    | 'contact_clicks'
    | 'listing_view'
    | 'store_view'
    | 'booking_started'
    | 'booking_completed'
    | 'payment_success'
    | 'payment_failure'
    | 'refund_initiated'
    | 'refund_completed',
  params?: Record<string, any>
) {
  if (typeof window === 'undefined') return;

  // 1. Google Analytics 4 mapping
  if (window.gtag && ANALYTICS_IDS.GA4) {
    window.gtag('event', eventName, params);
  }

  // 2. Microsoft Clarity custom event mapping
  if (window.clarity && ANALYTICS_IDS.CLARITY) {
    window.clarity('event', eventName);
  }

  // 3. Meta Pixel custom event mapping (Standard vs Custom conversions)
  if (window.fbq && ANALYTICS_IDS.META_PIXEL) {
    switch (eventName) {
      case 'signup':
        window.fbq('track', 'CompleteRegistration', params);
        break;
      case 'search':
        window.fbq('track', 'Search', params);
        break;
      case 'booking_intent':
      case 'booking_started':
        window.fbq('track', 'InitiateCheckout', params);
        break;
      case 'listing_view':
        window.fbq('track', 'ViewContent', params);
        break;
      case 'payment_success':
        window.fbq('track', 'Purchase', params);
        break;
      default:
        window.fbq('trackCustom', eventName, params);
        break;
    }
  }

  if (!isProd) {
    console.log(`[Analytics Hub] Custom Event [${eventName}]:`, params);
  }
}
