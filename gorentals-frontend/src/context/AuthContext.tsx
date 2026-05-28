"use client";

import React, { createContext, useState, useEffect } from 'react';
import type { Profile } from '@/types';
import { setToken, clearToken, authService } from '@/services/auth';
import { safeStorage } from '@/lib/safeStorage';
import { supabase } from '@/lib/supabase';
import { getToken } from '@/lib/cookies';

interface AuthContextType {
  user: Profile | null;
  token: string | null;
  isLoading: boolean;
  login: (token: string, user: Profile) => void;
  logout: () => void;
  updateUser: (newUser: Profile) => void;
  refreshUser: () => Promise<void>;
}

export type AuthUser = Profile;

export const AuthContext = createContext<AuthContextType | undefined>(undefined);

export function AuthProvider({ 
  children, 
  initialUser 
}: { 
  children: React.ReactNode; 
  initialUser: Profile | null; 
}) {
  const [user, setUser] = useState<Profile | null>(initialUser);
  const [token, setTokenState] = useState<string | null>(null);
  const [isLoading, setIsLoading] = useState(!initialUser);

  useEffect(() => {
    async function initAuth() {
      try {
        // 1. Check Supabase session first (the source of truth) with a timeout race
        const sessionPromise = supabase.auth.getSession();
        const sessionTimeout = new Promise<{ data: { session: null } }>((resolve) => 
          setTimeout(() => {
            console.warn('[AuthContext] getSession timed out, falling back to null');
            resolve({ data: { session: null } });
          }, 3000)
        );

        const { data: { session } } = await Promise.race([sessionPromise, sessionTimeout]);

        if (!session) {
          // Fallback: check cookie for legacy token
          const storedToken = getToken();
          if (!storedToken) {
            setUser(null);
            setTokenState(null);
            setIsLoading(false);
            return;
          }
        }

        const supabaseToken = session?.access_token;
        if (supabaseToken) {
          setTokenState(supabaseToken);
          setToken(supabaseToken);
        }

        // 2. Load cached user for instant UI response
        const storedUser = safeStorage.getItem('gorentals_user');
        if (storedUser) {
          try {
            setUser(JSON.parse(storedUser));
          } catch {
            safeStorage.removeItem('gorentals_user');
          }
        }

        // 3. Fetch fresh profile from Supabase with a timeout race
        try {
          const profilePromise = authService.getProfile();
          const profileTimeout = new Promise<never>((_, reject) =>
            setTimeout(() => reject(new Error('Profile fetch timed out')), 3000)
          );
          const profile = await Promise.race([profilePromise, profileTimeout]);
          setUser(profile);
          safeStorage.setItem('gorentals_user', JSON.stringify(profile));
        } catch (err: unknown) { 
          const _err = err as { message?: string };
          console.warn('[AuthContext] Could not fetch profile:', _err?.message);
        }
      } catch (err) {
        console.error('[AuthContext] Initialization failed:', err);
      } finally {
        setIsLoading(false);
      }
    }

    initAuth();

    // Listen for Supabase auth state changes
    const { data: { subscription } } = supabase.auth.onAuthStateChange(
      async (event, session) => {
        if (event === 'SIGNED_OUT') {
          setUser(null);
          setTokenState(null);
          clearToken();
          safeStorage.removeItem('gorentals_user');
        } else if ((event === 'SIGNED_IN' || event === 'TOKEN_REFRESHED') && session) {
          const newToken = session.access_token;
          setTokenState(newToken);
          setToken(newToken);
          try {
            const profile = await authService.getProfile();
            setUser(profile);
            safeStorage.setItem('gorentals_user', JSON.stringify(profile));
          } catch (e) {
            console.warn('[AuthContext] onAuthStateChange profile fetch failed:', e);
          }
        }
      }
    );

    // Listen for pageshow event to handle bfcache (back-forward cache) restores
    const handlePageShow = (event: PageTransitionEvent) => {
      if (event.persisted) {
        // Page was restored from the back-forward cache.
        // Silently refresh the session instead of a full page reload to avoid blink.
        supabase.auth.getSession().then(({ data: { session } }) => {
          if (!session) {
            setUser(null);
            setTokenState(null);
            clearToken();
            safeStorage.removeItem('gorentals_user');
          }
        });
      }
    };
    window.addEventListener('pageshow', handlePageShow);

    return () => {
      subscription.unsubscribe();
      window.removeEventListener('pageshow', handlePageShow);
    };
  }, []);

  const login = (newToken: string, newUser: Profile) => {
    setToken(newToken);
    safeStorage.setItem('gorentals_user', JSON.stringify(newUser));
    setTokenState(newToken);
    setUser(newUser);
  };


  const logout = async () => {
    // 1. Clear local state synchronously first to prevent any race conditions
    clearToken();
    setTokenState(null);
    setUser(null);

    // 2. Trigger Supabase signOut in the background
    try {
      await Promise.race([
        supabase.auth.signOut(),
        new Promise((_, reject) => setTimeout(() => reject(new Error('SignOut Timeout')), 1000))
      ]);
    } catch (err) {
      console.warn('[AuthContext] Supabase signOut timed out or failed:', err);
    }
    
    // 3. Force complete page refresh to clear all cached layouts/states
    if (typeof window !== 'undefined') {
      window.location.href = '/';
    }
  };

  const updateUser = (newUser: Profile) => {
    safeStorage.setItem('gorentals_user', JSON.stringify(newUser));
    setUser(newUser);
  };

  const refreshUser = async () => {
    try {
      const profile = await authService.getProfile();
      setUser(profile);
      safeStorage.setItem('gorentals_user', JSON.stringify(profile));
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
