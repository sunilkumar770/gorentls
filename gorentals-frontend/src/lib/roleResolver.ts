// src/lib/roleResolver.ts

export type AccountType = 'OWNER' | 'RENTER' | 'ADMIN' | 'SUPER_ADMIN';
export type ActiveMode = 'OWNER' | 'RENTER';
export type OwnerWorkspaceState = 'RENTER_ONLY' | 'OWNER_SETUP' | 'OWNER_READY';

export interface Viewer {
  userId?: string;
  accountType: AccountType;
  activeMode: ActiveMode;
  workspaceState?: OwnerWorkspaceState;
  shellBadge: string;
  isOwner: boolean;
}

/**
 * Resolves canonical account capability/role from userType or role fields.
 */
export function resolveAccountType(userType?: string | null, role?: string | null): AccountType {
  const raw = (userType || role || '').replace(/^ROLE_/, '').toUpperCase().trim();
  if (raw === 'OWNER') return 'OWNER';
  if (raw === 'ADMIN' || raw === 'SUPER_ADMIN') return raw as AccountType;
  return 'RENTER';
}

/**
 * Categorizes an account into one of three canonical workspace states:
 * - RENTER_ONLY: Not an owner or admin account.
 * - OWNER_SETUP: Owner account that has not completed verification or published at least 1 listing.
 * - OWNER_READY: Verified owner with at least 1 published listing.
 */
export function getOwnerWorkspaceState(
  accountType?: string | null,
  isVerified?: boolean,
  listingCount?: number
): OwnerWorkspaceState {
  const account = resolveAccountType(accountType);
  if (account !== 'OWNER' && account !== 'ADMIN' && account !== 'SUPER_ADMIN') {
    return 'RENTER_ONLY';
  }
  if (!isVerified || (listingCount !== undefined && listingCount < 1)) {
    return 'OWNER_SETUP';
  }
  return 'OWNER_READY';
}

/**
 * Resolves current UI active mode based on account capability, route context, client preference, and database preference.
 * Security guard: Renter accounts with bogus 'OWNER' preferences are prevented from activating OWNER mode.
 */
export function resolveActiveMode(
  accountType?: string | null,
  pathname?: string | null,
  savedMode?: string | null,
  databaseMode?: string | null
): ActiveMode {
  const account = resolveAccountType(accountType);

  if (pathname?.startsWith('/owner')) {
    return 'OWNER';
  }

  const candidate = (savedMode ?? databaseMode ?? '').trim().toUpperCase();
  if (candidate === 'OWNER' || candidate === 'RENTER') {
    // Only users with OWNER or ADMIN capabilities can activate OWNER mode
    if (candidate === 'OWNER' && account !== 'OWNER' && account !== 'ADMIN' && account !== 'SUPER_ADMIN') {
      return 'RENTER';
    }
    return candidate as ActiveMode;
  }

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
  activeMode?: string | null,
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
    if (activeMode === 'RENTER') return 'Owner · Renter view';
    return 'Owner';
  }

  return 'Renter';
}

/**
 * Builds a single canonical Viewer object to drive all shell headers, badges, navigation, and modes.
 */
export function buildViewer(
  user?: { 
    id?: string; 
    role?: string; 
    userType?: string; 
    fullName?: string; 
    activeMode?: string | null;
    isVerified?: boolean;
    listingCount?: number;
  } | null,
  pathname?: string | null,
  savedMode?: string | null
): Viewer {
  const isLoaded = Boolean(user && (user.id || user.role || user.userType));
  const accountType = resolveAccountType(user?.userType, user?.role);
  const activeMode = resolveActiveMode(accountType, pathname, savedMode, user?.activeMode);
  const shellBadge = getShellRoleBadge(accountType, pathname, activeMode, isLoaded);
  const workspaceState = getOwnerWorkspaceState(accountType, user?.isVerified, user?.listingCount);

  return {
    userId: user?.id,
    accountType,
    activeMode,
    workspaceState,
    shellBadge: isLoaded ? shellBadge : 'Loading mode...',
    isOwner: accountType === 'OWNER' || accountType === 'ADMIN' || accountType === 'SUPER_ADMIN'
  };
}
