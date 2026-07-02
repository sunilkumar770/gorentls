import { jwtDecode } from 'jwt-decode';
import { jwtVerify, importJWK } from 'jose';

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
    const decoded = jwtDecode<DecodedToken>(token);
    
    // Resolve user's actual application role/type from various metadata sources
    let resolvedRole = '';
    
    if (decoded.app_metadata?.user_type) {
      resolvedRole = decoded.app_metadata.user_type;
    } else if (decoded.user_metadata?.user_type) {
      resolvedRole = decoded.user_metadata.user_type;
    } else if (decoded.app_metadata?.role) {
      resolvedRole = decoded.app_metadata.role;
    } else if (decoded.user_metadata?.role) {
      resolvedRole = decoded.user_metadata.role;
    } else if (decoded.userType) {
      resolvedRole = decoded.userType;
    } else if (decoded.role && decoded.role !== 'authenticated') {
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
  const secretKey = process.env.TURNSTILE_SECRET_KEY;
  if (!secretKey) {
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

    const verifyData = await verifyResponse.json();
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
  const isDev = process.env.NODE_ENV === 'development';

  if (!jwtSecret) {
    if (isDev) {
      console.error(`[SECURITY WARNING] [${new Date().toISOString()}] SUPABASE_JWT_SECRET is not set! Using unverified token decode for local development. This fallback is strictly forbidden in production.`);
      return parseToken(token);
    }
    throw new Error('SUPABASE_JWT_SECRET is not configured. Token verification is required in non-development environments.');
  }
  
  // Decode header to inspect algorithm and key ID
  let alg = 'HS256';
  let kid: string | undefined;
  try {
    const header = jwtDecode<{ alg?: string; kid?: string }>(token, { header: true });
    if (header?.alg) {
      alg = header.alg;
    }
    if (header?.kid) {
      kid = header.kid;
    }
  } catch (e) {}

  if (alg !== 'HS256' && alg !== 'ES256') {
    if (isDev) {
      console.warn(`[DEV ONLY] Unsupported JWT algorithm: ${alg}. Falling back to unverified decode for local testing.`);
      return parseToken(token);
    }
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
      } catch (err) {
        throw new Error('SUPABASE_JWT_SECRET is not a valid JWK/JWKS JSON string for ES256 verification.');
      }

      if (!jwk) {
        throw new Error('No matching JWK found in JWKS for ES256 verification.');
      }

      const publicKey = await importJWK(jwk, 'ES256');
      const verifyResult = await jwtVerify(token, publicKey, { algorithms: ['ES256'] });
      payload = verifyResult.payload;
    } else {
      // HS256 Symmetric Verification
      const secret = new TextEncoder().encode(jwtSecret);
      const verifyResult = await jwtVerify(token, secret, { algorithms: ['HS256'] });
      payload = verifyResult.payload;
    }
    
    let rawType = '';
    if ((payload.user_metadata as any)?.user_type) {
      rawType = (payload.user_metadata as any).user_type;
    } else if ((payload.app_metadata as any)?.user_type) {
      rawType = (payload.app_metadata as any).user_type;
    } else if (payload.role && payload.role !== 'authenticated') {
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


