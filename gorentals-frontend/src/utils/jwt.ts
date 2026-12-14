import { jwtVerify, importJWK, decodeJwt, decodeProtectedHeader } from 'jose';

export interface UserJWT {
  sub: string;      // userId or email
  role: string;
  userType?: string; // Sometimes roles are mapped to userType
  exp: number;
  iat: number;
  email?: string;
  fullName?: string;
}

interface DecodedToken {
  sub?: string;
  role?: string;
  userType?: string;
  exp?: number;
  iat?: number;
  email?: string;
  app_metadata?: {
    user_type?: string;
    role?: string;
  };
  user_metadata?: {
    user_type?: string;
    role?: string;
    full_name?: string;
    name?: string;
  };
}

export function parseToken(token: string): UserJWT | null {
  try {
    const decoded = decodeJwt<DecodedToken>(token);
    
    // Resolve user's actual application role/type ONLY from server-controlled metadata sources (never user_metadata)
    let resolvedRole = '';
    
    if (decoded.app_metadata?.user_type) {
      resolvedRole = decoded.app_metadata.user_type;
    } else if (decoded.app_metadata?.role) {
      resolvedRole = decoded.app_metadata.role;
    } else if (decoded.role && decoded.role !== 'authenticated' && decoded.role !== 'anon') {
      resolvedRole = decoded.role;
    } else {
      resolvedRole = 'RENTER'; // Default fallback for authenticated users
    }

    // Standardize role (remove ROLE_ prefix, make uppercase)
    resolvedRole = resolvedRole.replace(/^ROLE_/, '').toUpperCase();

    const payload: UserJWT = {
      sub: decoded.sub || '',
      role: resolvedRole,
      userType: resolvedRole,
      exp: decoded.exp || 0,
      iat: decoded.iat || 0,
      email: decoded.email,
      fullName: decoded.user_metadata?.full_name || decoded.user_metadata?.name || '',
    };
    
    return payload;
  } catch {
    return null;
  }
}

export async function verifyTurnstileToken(token: string, ip: string = ''): Promise<boolean> {
  if (!token) return false;
  const secretKey = process.env.TURNSTILE_SECRET_KEY;
  const isProd = process.env.NODE_ENV === 'production' || process.env.VERCEL_ENV === 'production';

  if (!secretKey) {
    if (isProd) {
      console.error('[Turnstile] CRITICAL CONFIG ERROR: Turnstile secret key is missing in production — failing closed');
      return false;
    }
    console.log('[Turnstile] Secret key not configured. Bypassing check in development mode.');
    return true;
  }

  try {
    const verifyResponse = await fetch('https://challenges.cloudflare.com/turnstile/v0/siteverify', {
      method: 'POST',
      headers: {
        'Content-Type': 'application/json',
      },
      body: JSON.stringify({
        secret: secretKey,
        response: token,
        remoteip: ip,
      }),
    });

    const verifyData = await verifyResponse.json().catch(() => ({}));
    return !!verifyData.success;
  } catch (error) {
    console.error('[Turnstile] Verification error in helper:', error);
    return false;
  }
}

export async function verifyAndParseToken(
  token: string,
  turnstileToken?: string,
  ip?: string
): Promise<UserJWT | null> {
  if (!token) return null;

  if (turnstileToken) {
    const isBotChallengeValid = await verifyTurnstileToken(turnstileToken, ip);
    if (!isBotChallengeValid) {
      console.warn('[Security] verifyAndParseToken blocked request due to failed Turnstile validation.');
      return null;
    }
  }
  
  const jwtSecret = process.env.SUPABASE_JWT_SECRET;

  if (!jwtSecret) {
    throw new Error('SUPABASE_JWT_SECRET is not configured. Token verification is required.');
  }
  
  // Decode header to inspect algorithm and key ID
  let alg = 'HS256';
  let kid: string | undefined;
  try {
    let header: any;
    try {
      const firstPart = token.split('.')[0];
      if (firstPart) {
        const decodedHeaderJson = typeof Buffer !== 'undefined'
          ? Buffer.from(firstPart, 'base64url').toString('utf-8')
          : atob(firstPart.replace(/-/g, '+').replace(/_/g, '/'));
        header = JSON.parse(decodedHeaderJson);
      }
    } catch {}
    if (!header) {
      header = decodeProtectedHeader(token);
    }
    if (header?.alg) {
      alg = header.alg;
    }
    if (header?.kid) {
      kid = header.kid;
    }
  } catch {}

  if (alg !== 'HS256' && alg !== 'ES256') {
    throw new Error(`Unsupported JWT algorithm: ${alg}. Only HS256 and ES256 are accepted.`);
  }

  try {
    let payload: any;
    if (alg === 'ES256') {
      // Parse the secret as a JWKS if it is configured as a JSON string
      let jwk: any;
      try {
        const parsedSecret = JSON.parse(jwtSecret.trim());
        if (parsedSecret.keys && Array.isArray(parsedSecret.keys)) {
          // Find the matching key by kid, or fallback to the first key
          jwk = parsedSecret.keys.find((k: any) => k.kid === kid) || parsedSecret.keys[0];
        } else {
          jwk = parsedSecret;
        }
      } catch {
        throw new Error('SUPABASE_JWT_SECRET is not a valid JWK/JWKS JSON string for ES256 verification.');
      }

      if (!jwk) {
        throw new Error('No matching JWK found in JWKS for ES256 verification.');
      }

      const publicKey = await importJWK(jwk, 'ES256');
      const verifyResult = await jwtVerify(token, publicKey, { algorithms: ['ES256'] });
      payload = verifyResult.payload;
    } else {
      // HS256 Symmetric Verification using Web CryptoKey
      let cryptoKey: any;
      try {
        const rawSecret = typeof Buffer !== 'undefined'
          ? Buffer.from(jwtSecret, 'utf-8')
          : new TextEncoder().encode(jwtSecret);
        cryptoKey = await crypto.subtle.importKey(
          'raw',
          rawSecret,
          { name: 'HMAC', hash: 'SHA-256' },
          false,
          ['verify']
        );
      } catch {
        cryptoKey = new TextEncoder().encode(jwtSecret);
      }
      const verifyResult = await jwtVerify(token, cryptoKey, { algorithms: ['HS256'] });
      payload = verifyResult.payload;
    }
    
    let rawType = '';
    if ((payload.app_metadata as any)?.user_type) {
      rawType = (payload.app_metadata as any).user_type;
    } else if ((payload.app_metadata as any)?.role) {
      rawType = (payload.app_metadata as any).role;
    } else if (payload.role && payload.role !== 'authenticated' && payload.role !== 'anon') {
      rawType = payload.role as string;
    } else {
      rawType = 'RENTER';
    }
    const resolvedRole = rawType.replace(/^ROLE_/, '').toUpperCase();
      
    return {
      sub: payload.sub || '',
      role: resolvedRole,
      userType: resolvedRole,
      exp: payload.exp || 0,
      iat: payload.iat || 0,
      email: payload.email as string || '',
      fullName: (payload.user_metadata as any)?.full_name || (payload.user_metadata as any)?.name || '',
    };
  } catch (error) {
    console.error('[SECURITY ALARM] JWT crypt validation failed. Rejecting token:', error);
    return null;
  }
}

export function isTokenExpired(token: string | UserJWT): boolean {
  const payload = typeof token === 'string' ? parseToken(token) : token;
  if (!payload) return true;
  
  // exp is in seconds, Date.now() is in ms
  const buffer = 10; // 10s buffer
  return (payload.exp - buffer) < (Date.now() / 1000);
}


