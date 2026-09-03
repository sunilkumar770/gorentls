// src/lib/roleResolver.ts

export type AccountType = 'OWNER' | 'RENTER' | 'ADMIN' | 'SUPER_ADMIN';
export type ActiveMode = 'OWNER' | 'RENTER';

export interface Viewer {
  userId?: string;
  accountType: AccountType;
  activeMode: ActiveMode;
  shellBadge: string;
  isOwner: boolean;
}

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
  if (savedMode === 'owner' || savedMode === 'OWNER') return 'OWNER';
  if (savedMode === 'renter' || savedMode === 'RENTER') return 'RENTER';
  
  const account = resolveAccountType(accountType);
  if (account === 'OWNER' || account === 'ADMIN' || account === 'SUPER_ADMIN') {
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
  savedMode?: string | null,
  isUserLoaded?: boolean
): string {
  if (isUserLoaded === false) {
    return 'Loading mode...';
  }

  const account = resolveAccountType(accountType);
  if (account === 'ADMIN' || account === 'SUPER_ADMIN') {
    return 'Admin';
  }
  
  if (account === 'OWNER') {
    if (pathname?.startsWith('/owner')) return 'Owner';
    if (savedMode === 'owner' || savedMode === 'OWNER') return 'Owner';
    return 'Owner (Renter View)';
  }
  
  return 'Renter';
}

/**
 * Builds a single canonical Viewer object to drive all shell headers, badges, navigation, and modes.
 */
export function buildViewer(
  user?: { id?: string; role?: string; userType?: string; fullName?: string } | null,
  pathname?: string | null,
  savedMode?: string | null
): Viewer {
  const isLoaded = Boolean(user && (user.id || user.role || user.userType));
  const accountType = resolveAccountType(user?.userType, user?.role);
  const activeMode = resolveActiveMode(accountType, pathname, savedMode);
  const shellBadge = getShellRoleBadge(accountType, pathname, savedMode, isLoaded);

  return {
    userId: user?.id,
    accountType,
    activeMode,
    shellBadge: isLoaded ? shellBadge : 'Loading mode...',
    isOwner: accountType === 'OWNER' || accountType === 'ADMIN' || accountType === 'SUPER_ADMIN'
  };
}
