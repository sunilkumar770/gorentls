import type { NextResponse } from 'next/server';

export const AUTH_TOKEN_COOKIE = 'gorentals_token';
export const LEGACY_TOKEN_COOKIE = 'token';
export const AUTH_TOKEN_MAX_AGE_SECONDS = 60 * 60 * 24; // 1 day

export interface AuthCookieOptions {
  httpOnly: true;
  secure: boolean;
  sameSite: 'lax';
  path: '/';
  maxAge: number;
  domain?: string;
}

export interface CookieStoreLike {
  set: (
    name: string,
    value: string,
    options?: {
      httpOnly?: boolean;
      secure?: boolean;
      sameSite?: 'lax' | 'strict' | 'none' | boolean;
      path?: string;
      maxAge?: number;
      expires?: Date;
      domain?: string;
    }
  ) => unknown;
}

/**
 * Returns 'gorentls.com' ONLY in production for gorentls.com or *.gorentls.com.
 * Returns undefined on localhost, *.vercel.app previews, and lookalike domains (e.g. evilgorentls.com).
 */
export function resolveAuthCookieDomain(hostHeader: string | null | undefined): string | undefined {
  if (process.env.NODE_ENV !== 'production' || !hostHeader) {
    return undefined;
  }
  const hostname = hostHeader.split(',')[0].trim().split(':')[0].toLowerCase();
  if (hostname === 'gorentls.com' || hostname.endsWith('.gorentls.com')) {
    return 'gorentls.com';
  }
  return undefined;
}

export function getAuthCookieOptions(hostHeader: string | null | undefined): AuthCookieOptions {
  const domain = resolveAuthCookieDomain(hostHeader);
  return {
    httpOnly: true,
    secure: process.env.NODE_ENV === 'production',
    sameSite: 'lax',
    path: '/',
    maxAge: AUTH_TOKEN_MAX_AGE_SECONDS,
    domain,
  };
}

/**
 * Dual-scope cookie deletion: clears both domain-scoped ('gorentls.com') and host-only cookies
 * for gorentals_token and legacy token so RFC 6265 never leaves zombie cookies behind.
 */
export function clearAuthCookies(
  cookieJar: CookieStoreLike,
  hostHeader: string | null | undefined
): void {
  const domain = resolveAuthCookieDomain(hostHeader);
  const baseClear = {
    httpOnly: true,
    secure: process.env.NODE_ENV === 'production',
    sameSite: 'lax' as const,
    path: '/',
    maxAge: 0,
    expires: new Date(0),
  };

  for (const name of [AUTH_TOKEN_COOKIE, LEGACY_TOKEN_COOKIE]) {
    cookieJar.set(name, '', baseClear);
    if (domain) {
      cookieJar.set(name, '', { ...baseClear, domain });
    }
  }
}

/**
 * Copies every Set-Cookie from source to target preserving ALL attributes
 * (httpOnly, maxAge, expires, domain, path, sameSite, secure, priority, partitioned).
 */
export function copyResponseCookies(source: NextResponse, target: NextResponse): void {
  source.cookies.getAll().forEach((cookie) => {
    target.cookies.set(cookie);
  });
}
