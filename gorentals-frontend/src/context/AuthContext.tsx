'use client';

import React, { createContext, useContext, useState, useEffect } from 'react';
import { supabase } from '@/lib/supabase';
import { verifyAndParseToken, isTokenExpired } from '@/utils/jwt';
import { setToken, clearToken } from '@/services/auth';
import { getToken } from '@/lib/cookies';
import { safeStorage } from '@/lib/safeStorage';
import type { Profile } from '@/types';

interface AuthContextType {
  user: any;
  token: string | null;
  isLoading: boolean;
  login: (token: string, user: any) => void;
  logout: () => void;
  updateUser: (newUser: any) => void;
  refreshUser: () => Promise<void>;
}

export type AuthUser = Profile;

export const AuthContext = createContext<AuthContextType | undefined>(undefined);
if (typeof globalThis !== 'undefined') {
  if (!(globalThis as any).__forensic_auth_context_list) {
    (globalThis as any).__forensic_auth_context_list = [];
  }
  const forensicId = `AUTH_CTX_${(globalThis as any).__forensic_auth_context_list.length + 1}_${typeof window === 'undefined' ? 'SERVER' : 'CLIENT'}`;
  (AuthContext as any).__forensic_id = forensicId;
  (globalThis as any).__forensic_auth_context_list.push(AuthContext);
  console.log(`[FORENSIC] AuthContext instantiated: id=${forensicId}, isServer=${typeof window === 'undefined'}, global_count=${(globalThis as any).__forensic_auth_context_list.length}`);
}

export function AuthProvider({ 
  children,
  initialUser = null
}: { 
  children: React.ReactNode;
  initialUser?: any;
}) {
  const [user, setUser] = useState<any>(initialUser);
  const [token, setTokenState] = useState<string | null>(null);
  const [isLoading, setIsLoading] = useState<boolean>(!initialUser);
  const tokenRef = React.useRef<string | null>(null);

  useEffect(() => {
    tokenRef.current = token;
  }, [token]);

  useEffect(() => {
    async function initAuthSessionPipeline() {
      try {
        const { data: { session }, error } = await supabase.auth.getSession();
        let supabaseToken = session?.access_token || null;

        if (error || !supabaseToken) {
          // Fall back to reading the cookie token to prevent localStorage clearing desync loops
          const cookieToken = getToken();
          if (cookieToken) {
            const parsedClaims = await verifyAndParseToken(cookieToken);
            if (parsedClaims && !isTokenExpired(parsedClaims)) {
              supabaseToken = cookieToken;
            }
          }
        }

        if (!supabaseToken) {
          setUser(null);
          setTokenState(null);
          clearToken();
          return;
        }

        setTokenState(supabaseToken);
        setToken(supabaseToken);

        // Safe client parsing using our secure local verification engine
        const parsedClaims = await verifyAndParseToken(supabaseToken);
        if (parsedClaims) {
          const resolvedRole = (parsedClaims.userType || parsedClaims.role || 'RENTER') as string;
          const cleanRole = resolvedRole.replace(/^ROLE_/, '').toUpperCase();
          const profile = {
            id: parsedClaims.sub,
            email: parsedClaims.email || '',
            fullName: parsedClaims.fullName || 'GoRentls User',
            role: cleanRole,
            userType: cleanRole
          };
          setUser(profile);
          safeStorage.setItem('gorentals_user', JSON.stringify(profile));
        }

        // 🛡️ DEV QUARANTINE: Only execute legacy Spring Boot synchronizations in local environments
        if (process.env.NODE_ENV === 'development') {
          try {
            await fetch('http://127.0.0.1:8080/api/health', { 
              signal: AbortSignal.timeout(1500) // Avoid hanging development sockets
            });
          } catch (devErr) {
            console.info('[DEV NOTIFICATION] Local loopback sync skipped: Endpoint offline.');
          }
        }

      } catch (globalFault) {
        console.error('[AUTH CONTEXT EXCEPTION] Critical initialization failure:', globalFault);
        setUser(null);
        setTokenState(null);
        clearToken();
      } finally {
        // P0 Fix: Enforce compilation unblocking under ALL execution pathways to clear hydration stalls
        setIsLoading(false);
      }
    }

    initAuthSessionPipeline();

    // Bind clean listener channel for active token authentication mutations
    const { data: { subscription } } = supabase.auth.onAuthStateChange(async (event, session) => {
      if (event === 'SIGNED_OUT') {
        setUser(null);
        setTokenState(null);
        clearToken();
        safeStorage.removeItem('gorentals_user');
      } else if ((event === 'SIGNED_IN' || event === 'TOKEN_REFRESHED') && session) {
        const newToken = session.access_token;
        
        // Prevent redundant token write loops (Vector B)
        if (newToken === tokenRef.current) {
          setIsLoading(false);
          return;
        }

        setTokenState(newToken);
        setToken(newToken);
        try {
          const claims = await verifyAndParseToken(newToken);
          if (claims) {
            const resolvedRole = (claims.userType || claims.role || 'RENTER') as string;
            const cleanRole = resolvedRole.replace(/^ROLE_/, '').toUpperCase();
            const profile = {
              id: claims.sub,
              email: claims.email || '',
              fullName: claims.fullName || 'GoRentls User',
              role: cleanRole,
              userType: cleanRole
            };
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
      subscription.unsubscribe();
    };
  }, []);

  const login = (newToken: string, newUser: any) => {
    setToken(newToken);
    safeStorage.setItem('gorentals_user', JSON.stringify(newUser));
    setTokenState(newToken);
    setUser(newUser);
  };

  const logout = async () => {
    clearToken();
    setTokenState(null);
    setUser(null);
    safeStorage.removeItem('gorentals_user');

    try {
      await Promise.race([
        supabase.auth.signOut(),
        new Promise((_, reject) => setTimeout(() => reject(new Error('SignOut Timeout')), 1000))
      ]);
    } catch (err) {
      console.warn('[AuthContext] Supabase signOut timed out or failed:', err);
    }
    
    if (typeof window !== 'undefined') {
      window.location.href = '/';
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
        const claims = await verifyAndParseToken(session.access_token);
        if (claims) {
          const resolvedRole = (claims.userType || claims.role || 'RENTER') as string;
          const cleanRole = resolvedRole.replace(/^ROLE_/, '').toUpperCase();
          const profile = {
            id: claims.sub,
            email: claims.email || '',
            fullName: claims.fullName || 'GoRentls User',
            role: cleanRole,
            userType: cleanRole
          };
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
