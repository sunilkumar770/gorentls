import { NextResponse } from 'next/server';
import type { VerifiedBaseLocation } from '@/types';
import { checkRateLimit } from '@/utils/rateLimiter';

export const dynamic = 'force-dynamic';

const ALLOWED_HOSTS = new Set([
  'maps.app.goo.gl',
  'goo.gl',
  'maps.google.com',
  'www.google.com',
  'google.com',
]);

function isPrivateIpOrHost(hostname: string): boolean {
  const host = hostname.toLowerCase();
  if (
    host === 'localhost' ||
    host === '127.0.0.1' ||
    host === '::1' ||
    host === '169.254.169.254' ||
    host.endsWith('.internal') ||
    host.endsWith('.local')
  ) {
    return true;
  }
  // Check private IP ranges
  const ipv4Regex = /^(\d{1,3})\.(\d{1,3})\.(\d{1,3})\.(\d{1,3})$/;
  const match = host.match(ipv4Regex);
  if (match) {
    const octet1 = parseInt(match[1], 10);
    const octet2 = parseInt(match[2], 10);
    if (octet1 === 10) return true; // 10.0.0.0/8
    if (octet1 === 172 && octet2 >= 16 && octet2 <= 31) return true; // 172.16.0.0/12
    if (octet1 === 192 && octet2 === 168) return true; // 192.168.0.0/16
    if (octet1 === 169 && octet2 === 254) return true; // 169.254.0.0/16
    if (octet1 === 127) return true; // 127.0.0.0/8
    if (octet1 === 0) return true;
  }
  return false;
}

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
    if (isPrivateIpOrHost(host) || !ALLOWED_HOSTS.has(host)) {
      return NextResponse.json(
        { error: 'Untrusted domain. Only official Google Maps URLs are allowed.' },
        { status: 403 }
      );
    }

    let finalUrl = trimmed;

    // Follow HTTP redirects safely with timeout
    if (host === 'maps.app.goo.gl' || host === 'goo.gl') {
      try {
        const redirectRes = await fetch(parsedUrl.toString(), {
          method: 'HEAD',
          redirect: 'follow',
          signal: AbortSignal.timeout(4000),
          headers: {
            'User-Agent': 'GoRentls-AddressVerifier/1.0',
          },
        });

        if (redirectRes.url) {
          const targetParsed = new URL(redirectRes.url);
          const targetHost = targetParsed.hostname.toLowerCase();
          if (isPrivateIpOrHost(targetHost) || !ALLOWED_HOSTS.has(targetHost)) {
            return NextResponse.json(
              { error: 'Redirected to untrusted domain.' },
              { status: 403 }
            );
          }
          finalUrl = redirectRes.url;
        }
      } catch (err) {
        console.warn('[resolve-link] Redirect follow HEAD failed, trying GET:', err);
        try {
          const getRes = await fetch(parsedUrl.toString(), {
            method: 'GET',
            redirect: 'follow',
            signal: AbortSignal.timeout(4000),
            headers: {
              'User-Agent': 'GoRentls-AddressVerifier/1.0',
            },
          });
          if (getRes.url) {
            const targetParsed = new URL(getRes.url);
            const targetHost = targetParsed.hostname.toLowerCase();
            if (isPrivateIpOrHost(targetHost) || !ALLOWED_HOSTS.has(targetHost)) {
              return NextResponse.json(
                { error: 'Redirected to untrusted domain.' },
                { status: 403 }
              );
            }
            finalUrl = getRes.url;
          }
        } catch (getErr) {
          console.error('[resolve-link] Failed to follow redirects:', getErr);
        }
      }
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
        const geoData = await geoRes.json();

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
