'use client';

import React, { createContext, useContext, useState, useEffect } from 'react';
import { useRouter } from 'next/navigation';
import { supabase } from '@/lib/supabase';
import { parseToken, isTokenExpired } from '@/utils/jwt';
import { setToken, clearToken } from '@/services/auth';
import { getToken } from '@/lib/cookies';
import { safeStorage } from '@/lib/safeStorage';
import { invalidateSwrCache } from '@/lib/swrCache';
import { invalidateListingCache, invalidateAvailabilityCache } from '@/services/listings';
import type { Profile } from '@/types';

function hasStaleClientSession(): boolean {
  if (typeof window === 'undefined') return false;
  if (getToken()) return true;
  if (safeStorage.getItem('gorentals_user')) return true;
  if (typeof document !== 'undefined' && /(?:^|;\s*)token=[^;]+/.test(document.cookie)) {
    return true;
  }
  return false;
}

function isLoginClearRedirect(): boolean {
  if (typeof window === 'undefined') return false;
  return (
    window.location.pathname === '/login' &&
    new URLSearchParams(window.location.search).get('clear') === 'true'
  );
}

function isResetPasswordRoute(): boolean {
  if (typeof window === 'undefined') return false;
  return window.location.pathname === '/reset-password';
}

interface AuthContextType {
  user: any;
  token: string | null;
  isLoading: boolean;
  login: (token: string, user: any, refreshToken?: string) => void;
  logout: () => void;
  updateUser: (newUser: any) => void;
  refreshUser: () => Promise<void>;
}

export type AuthUser = Profile;

export const AuthContext = createContext<AuthContextType | undefined>(undefined);

export function AuthProvider({ 
  children,
  initialUser = null
}: { 
  children: React.ReactNode;
  initialUser?: any;
}) {
  const router = useRouter();
  const [user, setUser] = useState<any>(initialUser);
  const [token, setTokenState] = useState<string | null>(null);
  const [isLoading, setIsLoading] = useState<boolean>(!initialUser);
  const tokenRef = React.useRef<string | null>(null);
  const clearInFlightRef = React.useRef<boolean>(false);

  useEffect(() => {
    tokenRef.current = token;
  }, [token]);

  useEffect(() => {
    let isMounted = true;

    const clearStaleSession = (force = false) => {
      if (clearInFlightRef.current) return;
      if (!force && !hasStaleClientSession()) return;

      clearInFlightRef.current = true;
      safeStorage.removeItem('gorentals_user');
      Promise.resolve(clearToken())
        .catch((err) => {
          console.warn('[AuthContext] clearToken warning:', err);
        })
        .finally(() => {
          clearInFlightRef.current = false;
        });
    };

    async function initAuthSessionPipeline() {
      try {
        if (isLoginClearRedirect() || isResetPasswordRoute()) {
          if (isMounted) {
            tokenRef.current = null;
            setUser(null);
            setTokenState(null);
          }
          return;
        }

        const { data: { session }, error } = await supabase.auth.getSession();
        if (!isMounted) return;

        let supabaseToken = session?.access_token || null;

        if (error || !supabaseToken) {
          // Fall back to reading the cookie token to prevent localStorage clearing desync loops
          const cookieToken = getToken();
          if (cookieToken) {
            const parsedClaims = parseToken(cookieToken);
            if (parsedClaims && !isTokenExpired(parsedClaims)) {
              supabaseToken = cookieToken;
            }
          }
        }

        if (!supabaseToken) {
          tokenRef.current = null;
          setUser(null);
          setTokenState(null);
          clearStaleSession();
          return;
        }

        tokenRef.current = supabaseToken;
        setTokenState(supabaseToken);
        Promise.resolve(setToken(supabaseToken)).catch((err) => {
          console.warn('[AuthContext] setToken warning:', err);
        });
        
        // Authenticate Realtime WebSocket for owner alert sync
        supabase.realtime.setAuth(supabaseToken);

        // Safe client decoding without requiring private server-side JWT secrets
        const parsedClaims = parseToken(supabaseToken);
        if (parsedClaims) {
          const resolvedRole = (parsedClaims.userType || parsedClaims.role || 'RENTER') as string;
          const cleanRole = resolvedRole.replace(/^ROLE_/, '').toUpperCase();
          const profile: Record<string, any> = {
            id: parsedClaims.sub,
            email: parsedClaims.email || '',
            fullName: parsedClaims.fullName || 'GoRentls User',
            role: cleanRole,
            userType: cleanRole
          };
          // OWN-04: Fetch user_type, full_name, kycStatus, isVerified from DB
          if (parsedClaims.sub) {
            try {
              const [userRes, profileRes] = await Promise.all([
                supabase.from('users').select('user_type, full_name').eq('id', parsedClaims.sub).maybeSingle(),
                supabase.from('user_profiles').select('kyc_status').eq('user_id', parsedClaims.sub).maybeSingle()
              ]);
              if (userRes?.data?.user_type) {
                const dbRole = userRes.data.user_type.replace(/^ROLE_/, '').toUpperCase();
                profile.role = dbRole;
                profile.userType = dbRole;
              }
              if (userRes?.data?.full_name) {
                profile.fullName = userRes.data.full_name;
              }
              if (profileRes?.data) {
                profile.kycStatus = profileRes.data.kyc_status || 'NOT_SUBMITTED';
                profile.isVerified = profile.kycStatus === 'APPROVED';
              }
            } catch {
              // Non-blocking: fallback to no KYC info
            }
          }
          setUser(profile);
          safeStorage.setItem('gorentals_user', JSON.stringify(profile));
        }



      } catch (globalFault) {
        console.error('[AUTH CONTEXT EXCEPTION] Critical initialization failure:', globalFault);
        if (isMounted) {
          tokenRef.current = null;
          setUser(null);
          setTokenState(null);
          if (!isLoginClearRedirect()) {
            clearStaleSession();
          }
        }
      } finally {
        // P0 Fix: Enforce compilation unblocking under ALL execution pathways to clear hydration stalls
        if (isMounted) {
          setIsLoading(false);
        }
      }
    }

    initAuthSessionPipeline();

    // Bind clean listener channel for active token authentication mutations
    const { data: { subscription } } = supabase.auth.onAuthStateChange(async (event, session) => {
      if ((event as string) === 'PASSWORD_RECOVERY' || isResetPasswordRoute()) {
        tokenRef.current = null;
        setUser(null);
        setTokenState(null);
        setIsLoading(false);
        return;
      }
      if (event === 'SIGNED_OUT') {
        const hadClientSession = Boolean(tokenRef.current) || hasStaleClientSession();
        tokenRef.current = null;
        setUser(null);
        setTokenState(null);
        if (hadClientSession && !clearInFlightRef.current && !isLoginClearRedirect()) {
          clearStaleSession(true);
        } else {
          safeStorage.removeItem('gorentals_user');
        }
      } else if ((event === 'SIGNED_IN' || event === 'TOKEN_REFRESHED' || event === 'USER_UPDATED') && session) {
        if (isLoginClearRedirect()) {
          setIsLoading(false);
          return;
        }

        const newToken = session.access_token;
        
        // Prevent redundant token write loops (Vector B)
        if (newToken === tokenRef.current) {
          setIsLoading(false);
          return;
        }

        tokenRef.current = newToken;
        setTokenState(newToken);
        Promise.resolve(setToken(newToken)).catch((err) => {
          console.warn('[AuthContext] onAuthStateChange setToken warning:', err);
        });
        
        // Authenticate Realtime WebSocket for owner alert sync
        supabase.realtime.setAuth(newToken);
        try {
          const claims = parseToken(newToken);
          if (claims) {
            const resolvedRole = (claims.userType || claims.role || 'RENTER') as string;
            const cleanRole = resolvedRole.replace(/^ROLE_/, '').toUpperCase();
            const profile: Record<string, any> = {
              id: claims.sub,
              email: claims.email || '',
              fullName: claims.fullName || 'GoRentls User',
              role: cleanRole,
              userType: cleanRole
            };
            // OWN-04: Fetch user_type, full_name, kycStatus, isVerified from DB
            if (claims.sub) {
              try {
                const [userRes, profileRes] = await Promise.all([
                  supabase.from('users').select('user_type, full_name').eq('id', claims.sub).maybeSingle(),
                  supabase.from('user_profiles').select('kyc_status').eq('user_id', claims.sub).maybeSingle()
                ]);
                if (userRes?.data?.user_type) {
                  const dbRole = userRes.data.user_type.replace(/^ROLE_/, '').toUpperCase();
                  profile.role = dbRole;
                  profile.userType = dbRole;
                }
                if (userRes?.data?.full_name) {
                  profile.fullName = userRes.data.full_name;
                }
                if (profileRes?.data) {
                  profile.kycStatus = profileRes.data.kyc_status || 'NOT_SUBMITTED';
                  profile.isVerified = profile.kycStatus === 'APPROVED';
                }
              } catch {
                // Non-blocking
              }
            }
            setUser(profile);
            safeStorage.setItem('gorentals_user', JSON.stringify(profile));
          }
        } catch (e) {
          console.warn('[AuthContext] onAuthStateChange claims parse failed:', e);
        }
      }
      setIsLoading(false);
    });

    return () => {
      isMounted = false;
      subscription.unsubscribe();
    };
  }, []);

  const login = (newToken: string, newUser: any, refreshToken?: string) => {
    clearInFlightRef.current = false;
    tokenRef.current = newToken;
    setTokenState(newToken);
    setUser(newUser);
    safeStorage.setItem('gorentals_user', JSON.stringify(newUser));
    setIsLoading(false);
    Promise.resolve(setToken(newToken)).catch((err) => {
      console.warn('[AuthContext] login setToken warning:', err);
    });
    if (newToken && refreshToken) {
      Promise.resolve(
        supabase.auth.setSession({
          access_token: newToken,
          refresh_token: refreshToken,
        })
      ).catch((err) => {
        console.warn('[AuthContext] login setSession warning:', err);
      });
    }
  };

  const logout = async () => {
    clearInFlightRef.current = true;
    tokenRef.current = null;
    setTokenState(null);
    setUser(null);
    safeStorage.removeItem('gorentals_user');
    safeStorage.removeItem('gorentals_create_listing_draft_v1');
    safeStorage.removeItem('gorentls_kyc_store_draft_backup');
    safeStorage.removeItem('gorentls_kyc_gst_draft_backup');
    safeStorage.removeItem('gorentls_kyc_payout_draft_backup');
    invalidateSwrCache();
    invalidateListingCache();
    invalidateAvailabilityCache();

    try {
      await Promise.race([
        Promise.all([
          Promise.resolve(clearToken()).catch((err) => {
            console.warn('[AuthContext] clearToken warning during logout:', err);
          }),
          Promise.resolve(supabase.auth.signOut()).catch((err) => {
            console.warn('[AuthContext] Supabase signOut timed out or failed:', err);
          }),
        ]),
        new Promise((_, reject) => setTimeout(() => reject(new Error('SignOut Timeout')), 1500))
      ]);
    } catch (err) {
      console.warn('[AuthContext] Logout timed out or failed:', err);
    } finally {
      clearInFlightRef.current = false;
    }
    
    if (typeof window !== 'undefined') {
      router.push('/');
    }
  };

  const updateUser = (newUser: any) => {
    safeStorage.setItem('gorentals_user', JSON.stringify(newUser));
    setUser(newUser);
  };

  const refreshUser = async () => {
    try {
      const { data: { session } } = await supabase.auth.getSession();
      if (session?.access_token) {
        const claims = parseToken(session.access_token);
        if (claims) {
          const resolvedRole = (claims.userType || claims.role || 'RENTER') as string;
          const cleanRole = resolvedRole.replace(/^ROLE_/, '').toUpperCase();
          const profile: Record<string, any> = {
            id: claims.sub,
            email: claims.email || '',
            fullName: claims.fullName || 'GoRentls User',
            role: cleanRole,
            userType: cleanRole
          };
          // OWN-04: Fetch user_type, full_name, kycStatus, isVerified from DB
          if (claims.sub) {
            try {
              const [userRes, profileRes] = await Promise.all([
                supabase.from('users').select('user_type, full_name').eq('id', claims.sub).maybeSingle(),
                supabase.from('user_profiles').select('kyc_status').eq('user_id', claims.sub).maybeSingle()
              ]);
              if (userRes?.data?.user_type) {
                const dbRole = userRes.data.user_type.replace(/^ROLE_/, '').toUpperCase();
                profile.role = dbRole;
                profile.userType = dbRole;
              }
              if (userRes?.data?.full_name) {
                profile.fullName = userRes.data.full_name;
              }
              if (profileRes?.data) {
                profile.kycStatus = profileRes.data.kyc_status || 'NOT_SUBMITTED';
                profile.isVerified = profile.kycStatus === 'APPROVED';
              }
            } catch {
              // Non-blocking
            }
          }
          setUser(profile);
          safeStorage.setItem('gorentals_user', JSON.stringify(profile));
        }
      }
    } catch (err) {
      console.error('[AuthContext] Refresh failed:', err);
      throw err;
    }
  };

  return (
    <AuthContext.Provider value={{ user, token, isLoading, login, logout, updateUser, refreshUser }}>
      {children}
    </AuthContext.Provider>
  );
}

export const useAuth = () => {
  const context = useContext(AuthContext);
  if (context === undefined) {
    throw new Error('useAuth must be used within an AuthProvider');
  }
  return context;
};
