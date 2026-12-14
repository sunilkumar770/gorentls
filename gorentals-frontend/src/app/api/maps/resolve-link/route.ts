import { NextResponse } from 'next/server';
import type { VerifiedBaseLocation } from '@/types';
import { checkRateLimit } from '@/utils/rateLimiter';
import { isPrivateIp, isPrivateHostOrIp } from '@/lib/network/ssrf';

export const dynamic = 'force-dynamic';

const ALLOWED_HOSTS = new Set([
  'maps.app.goo.gl',
  'goo.gl',
  'maps.google.com',
  'www.google.com',
  'google.com',
]);

export async function POST(req: Request) {
  try {
    // 1. IP Rate Limiting Guard
    const clientIp = req.headers.get('x-forwarded-for')?.split(',')[0].trim() || '127.0.0.1';
    const rateLimit = await checkRateLimit(clientIp, undefined, '/api/maps/resolve-link');
    if (rateLimit.isBlocked) {
      return NextResponse.json(
        { error: `Too many link resolution requests. Please wait ${rateLimit.retryAfterSeconds}s.` },
        { status: 429, headers: { 'Retry-After': String(rateLimit.retryAfterSeconds) } }
      );
    }

    const { url } = await req.json();

    if (!url || typeof url !== 'string') {
      return NextResponse.json({ error: 'URL is required' }, { status: 400 });
    }

    const trimmed = url.trim();
    let parsedUrl: URL;
    try {
      parsedUrl = new URL(trimmed);
    } catch {
      return NextResponse.json({ error: 'Malformed URL format' }, { status: 400 });
    }

    if (parsedUrl.protocol !== 'http:' && parsedUrl.protocol !== 'https:') {
      return NextResponse.json({ error: 'Only HTTP/HTTPS URLs are allowed' }, { status: 400 });
    }

    const host = parsedUrl.hostname.toLowerCase();
    if (isPrivateIp(host) || await isPrivateHostOrIp(host) || !ALLOWED_HOSTS.has(host)) {
      return NextResponse.json(
        { error: 'Untrusted domain. Only official Google Maps URLs are allowed.' },
        { status: 403 }
      );
    }

    let finalUrl = trimmed;

    // Follow HTTP redirects safely with manual inspection and SSRF defense
    const MAX_REDIRECTS = 5;
    let redirectCount = 0;
    let currentUrl = trimmed;

    while (redirectCount < MAX_REDIRECTS) {
      const currentParsed = new URL(currentUrl);
      const currentHost = currentParsed.hostname.toLowerCase();

      // Check protocol
      if (currentParsed.protocol !== 'http:' && currentParsed.protocol !== 'https:') {
        return NextResponse.json({ error: 'Only HTTP/HTTPS URLs are allowed' }, { status: 400 });
      }

      // Check domain allowlist & SSRF IP
      if (!ALLOWED_HOSTS.has(currentHost) || isPrivateIp(currentHost) || await isPrivateHostOrIp(currentHost)) {
        return NextResponse.json(
          { error: 'Blocked: Redirect to untrusted domain or private/metadata IP address.' },
          { status: 403 }
        );
      }

      // If current host is not a shortening domain, we arrived at destination
      if (currentHost !== 'maps.app.goo.gl' && currentHost !== 'goo.gl') {
        finalUrl = currentUrl;
        break;
      }

      try {
        const response = await fetch(currentUrl, {
          method: 'HEAD',
          redirect: 'manual',
          signal: AbortSignal.timeout(4000),
          headers: {
            'User-Agent': 'GoRentls-AddressVerifier/1.0',
          },
        });

        const isRedirect = response.status >= 300 && response.status < 400;
        const location = response.headers.get('location');

        if (isRedirect && location) {
          redirectCount++;
          // Resolve relative redirects against currentUrl
          const nextUrl = new URL(location, currentUrl).toString();
          const nextParsed = new URL(nextUrl);
          const nextHost = nextParsed.hostname.toLowerCase();

          // Immediate SSRF filter on redirect target
          if (isPrivateIp(nextHost) || await isPrivateHostOrIp(nextHost) || !ALLOWED_HOSTS.has(nextHost)) {
            return NextResponse.json(
              { error: 'Blocked: Redirect target points to untrusted domain or private IP.' },
              { status: 403 }
            );
          }

          currentUrl = nextUrl;
          finalUrl = nextUrl;
        } else {
          // No redirect returned
          finalUrl = currentUrl;
          break;
        }
      } catch (err: any) {
        console.warn('[resolve-link] Redirect inspection error:', err.message || err);
        break;
      }
    }

    if (redirectCount >= MAX_REDIRECTS) {
      return NextResponse.json({ error: 'Too many redirects' }, { status: 400 });
    }

    // Extract coordinates from final URL using standard URL parsing and regex fallback
    let lat: number | null = null;
    let lng: number | null = null;

    try {
      const u = new URL(finalUrl);
      const q = u.searchParams.get('q') || u.searchParams.get('ll');
      if (q && q.includes(',')) {
        const [qLat, qLng] = q.split(',').map(Number);
        if (!isNaN(qLat) && !isNaN(qLng)) {
          lat = qLat;
          lng = qLng;
        }
      }
    } catch {}

    if (lat === null || lng === null) {
      const match = finalUrl.match(/@(-?\d+\.\d+),(-?\d+\.\d+)/) ||
                    finalUrl.match(/place\/(-?\d+\.\d+),(-?\d+\.\d+)/) ||
                    finalUrl.match(/search\/(-?\d+\.\d+),(-?\d+\.\d+)/);
      if (match) {
        lat = parseFloat(match[1]);
        lng = parseFloat(match[2]);
      }
    }

    if (lat === null || lng === null || isNaN(lat) || isNaN(lng) || lat < -90 || lat > 90 || lng < -180 || lng > 180) {
      return NextResponse.json({
        success: false,
        resolvedUrl: finalUrl,
        error: 'Could not extract valid latitude/longitude coordinates from the provided Google Maps link.',
      }, { status: 422 });
    }

    const apiKey = process.env.GOOGLE_MAPS_SERVER_API_KEY || process.env.NEXT_PUBLIC_GOOGLE_MAPS_API_KEY;
    let baseLocation: VerifiedBaseLocation = {
      placeId: '',
      formattedAddress: `${lat.toFixed(6)}, ${lng.toFixed(6)}`,
      locality: '',
      city: '',
      state: '',
      postalCode: '',
      country: 'India',
      lat: Number(lat.toFixed(7)),
      lng: Number(lng.toFixed(7)),
      accuracyMeters: null,
      source: 'url',
      trustLevel: 'LOW_TRUST',
      isVerified: true,
      verifiedAt: new Date().toISOString(),
    };

    // If API key is present, reverse geocode server-side
    if (apiKey) {
      try {
        const geoRes = await fetch(
          `https://maps.googleapis.com/maps/api/geocode/json?latlng=${lat},${lng}&key=${apiKey}`
        );
        const geoData = await geoRes.json().catch(() => ({}));

        if (geoData.status === 'OK' && geoData.results?.[0]) {
          const place = geoData.results[0];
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

          baseLocation = {
            placeId: place.place_id || '',
            formattedAddress: place.formatted_address || `${lat.toFixed(6)}, ${lng.toFixed(6)}`,
            locality: pickedLocality,
            city: pickedCity,
            state: pickedState,
            postalCode: pickedPincode,
            country: 'India',
            lat: Number(lat.toFixed(7)),
            lng: Number(lng.toFixed(7)),
            accuracyMeters: null,
            source: 'url',
            trustLevel: 'LOW_TRUST',
            isVerified: true,
            verifiedAt: new Date().toISOString(),
          };
        }
      } catch (geoErr) {
        console.error('[resolve-link] Reverse geocoding fetch error:', geoErr);
      }
    }

    return NextResponse.json({
      success: true,
      resolvedUrl: finalUrl,
      baseLocation,
    });
  } catch (error) {
    console.error('[resolve-link] Uncaught exception:', error);
    return NextResponse.json({ error: 'Internal server error while resolving link' }, { status: 500 });
  }
}
