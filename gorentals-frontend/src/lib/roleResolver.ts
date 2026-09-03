// src/lib/roleResolver.ts
export type AccountType = 'OWNER' | 'RENTER' | 'ADMIN' | 'SUPER_ADMIN';
export type ActiveMode = 'OWNER' | 'RENTER';

/**
 * Resolves canonical account capability/role from userType or role fields.
 */
export function resolveAccountType(userType?: string | null, role?: string | null): AccountType {
  const raw = (userType || role || '').replace(/^ROLE_/, '').toUpperCase();
  if (raw === 'OWNER') return 'OWNER';
  if (raw === 'ADMIN' || raw === 'SUPER_ADMIN') return raw as AccountType;
  return 'RENTER';
}

/**
 * Resolves current UI active mode based on account capability, current route, and saved preference.
 */
export function resolveActiveMode(
  accountType?: string | null,
  pathname?: string | null,
  savedMode?: string | null
): ActiveMode {
  if (pathname?.startsWith('/owner')) return 'OWNER';
  if (pathname === '/dashboard' || pathname?.startsWith('/dashboard/')) {
    if (savedMode === 'owner' || savedMode === 'OWNER') return 'OWNER';
    if (savedMode === 'renter' || savedMode === 'RENTER') return 'RENTER';
  }
  
  const resolvedAccount = resolveAccountType(accountType);
  if (resolvedAccount === 'OWNER' || resolvedAccount === 'ADMIN' || resolvedAccount === 'SUPER_ADMIN') {
    return 'OWNER';
  }
  
  return 'RENTER';
}

/**
 * Formats user-facing header shell badge label based on account type, active mode, and current route.
 */
export function getShellRoleBadge(
  accountType?: string | null,
  pathname?: string | null,
  savedMode?: string | null
): string {
  const account = resolveAccountType(accountType);
  if (account === 'ADMIN' || account === 'SUPER_ADMIN') {
    return 'Admin';
  }
  
  const isOwnerRoute = pathname?.startsWith('/owner');
  if (account === 'OWNER') {
    if (isOwnerRoute) return 'Owner';
    return 'Owner (Renter View)';
  }
  
  return 'Renter';
}
