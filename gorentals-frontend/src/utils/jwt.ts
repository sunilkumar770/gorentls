import { jwtDecode } from 'jwt-decode';

export interface UserJWT {
  sub: string;      // userId or email
  role: string;
  userType?: string; // Sometimes roles are mapped to userType
  exp: number;
  iat: number;
}

interface DecodedToken {
  sub?: string;
  role?: string;
  userType?: string;
  exp?: number;
  iat?: number;
  app_metadata?: {
    user_type?: string;
    role?: string;
  };
  user_metadata?: {
    user_type?: string;
    role?: string;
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
    };
    
    return payload;
  } catch {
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

