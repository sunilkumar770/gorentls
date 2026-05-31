// src/hooks/useAuth.ts
'use client'
import { useContext } from 'react';
import { AuthContext } from '@/context/AuthContext';

export function useAuth() {
  const ctx = useContext(AuthContext);
  console.log(`[FORENSIC] useAuth called: hook_ctx_id=${(AuthContext as any).__forensic_id}, ctx_resolved=${!!ctx}, isServer=${typeof window === 'undefined'}`);
  if (!ctx) throw new Error('useAuth must be used inside AuthProvider');
  
  const user = ctx.user;
  const role = user?.userType ?? ''; // Note: src/contexts/AuthContext uses userType in Profile

  return {
    ...ctx,
    isAuthenticated: !!user,
    isAdmin: role === 'ADMIN' || role === 'SUPER_ADMIN',
    isSuperAdmin: role === 'SUPER_ADMIN',
    isOwner: role === 'OWNER',
    isRenter: role === 'RENTER',
    userType: role, // compatibility
    profile: user, // compatibility
    loading: ctx.isLoading, // compatibility
  }
}
