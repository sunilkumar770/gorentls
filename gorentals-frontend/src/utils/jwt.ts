import { jwtDecode } from 'jwt-decode';
import { jwtVerify } from 'jose';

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

export async function verifyAndParseToken(token: string): Promise<UserJWT | null> {
  if (!token) return null;
  
  const jwtSecret = process.env.SUPABASE_JWT_SECRET;
  const isDev = process.env.NODE_ENV === 'development';

  if (!jwtSecret) {
    if (isDev) {
      console.warn('[DEV ONLY] SUPABASE_JWT_SECRET not set. Unverified decode for local testing.');
      return parseToken(token);
    }
    throw new Error('SUPABASE_JWT_SECRET is not configured. Token verification is required in non-development environments.');
  }
  
  // Decode header to inspect algorithm. Asymmetric tokens (e.g., ES256) cannot be verified symmetrically.
  let alg = 'HS256';
  try {
    const header = jwtDecode<{ alg?: string }>(token, { header: true });
    if (header?.alg) {
      alg = header.alg;
    }
  } catch (e) {}

  if (alg !== 'HS256') {
    if (isDev) {
      console.warn(`[DEV ONLY] Unsupported JWT algorithm: ${alg}. Falling back to unverified decode for local testing.`);
      return parseToken(token);
    }
    throw new Error(`Unsupported JWT algorithm: ${alg}. Only HS256 is accepted.`);
  }

  try {
    const secret = new TextEncoder().encode(jwtSecret);
    // Cryptographically verify the token signature via HS256 to block arbitrary spoofing attempts
    const { payload } = await jwtVerify(token, secret, { algorithms: ['HS256'] });
    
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
    let headerDetails = {};
    try {
      headerDetails = jwtDecode(token, { header: true });
    } catch (e) {}
    console.error('[SECURITY ALARM] JWT crypt validation failed. Rejecting token:', error, 'JWT Header:', headerDetails);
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


