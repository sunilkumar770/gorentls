// src/lib/roleResolver.ts

export type AccountType = 'OWNER' | 'RENTER' | 'ADMIN' | 'SUPER_ADMIN';
export type ActiveMode = 'OWNER' | 'RENTER';
export type OwnerWorkspaceState = 'RENTER_ONLY' | 'OWNER_SETUP' | 'OWNER_READY' | 'OWNER_LOADING';

export interface Viewer {
  userId?: string;
  accountType: AccountType;
  activeMode: ActiveMode;
  workspaceState?: OwnerWorkspaceState;
  shellBadge: string;
  isOwner: boolean;
  isVerified: boolean;
}

/**
 * Resolves canonical account capability/role from userType or role fields.
 * Precedence rule: The authoritative primary field (dbUserType) strictly takes priority over sessionRole.
 */
export function resolveAccountType(dbUserType?: string | null, sessionRole?: string | null): AccountType {
  const clean = (val?: string | null) => (val || '').replace(/^ROLE_/, '').toUpperCase().trim();
  const authoritative = clean(dbUserType) || clean(sessionRole);
  if (authoritative === 'SUPER_ADMIN') return 'SUPER_ADMIN';
  if (authoritative === 'ADMIN') return 'ADMIN';
  if (authoritative === 'OWNER') return 'OWNER';
  return 'RENTER';
}

/**
 * Categorizes an account into one of four canonical workspace states:
 * - RENTER_ONLY: Not an owner or admin account.
 * - OWNER_LOADING: User is an owner but verification/listing eligibility data is still unresolved.
 * - OWNER_SETUP: Owner account that has not completed verification or published at least 1 listing.
 * - OWNER_READY: Verified owner with at least 1 published listing.
 */
export function getOwnerWorkspaceState(
  accountType?: string | null,
  isVerified?: boolean | null,
  listingCount?: number | null,
): OwnerWorkspaceState {
  const account = resolveAccountType(accountType);
  if (account === 'ADMIN' || account === 'SUPER_ADMIN') {
    return 'OWNER_READY';
  }
  if (account !== 'OWNER') {
    return 'RENTER_ONLY';
  }
  if (isVerified === undefined || isVerified === null || listingCount === undefined || listingCount === null) {
    return 'OWNER_LOADING';
  }
  if (!isVerified || listingCount < 1) {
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
  databaseMode?: string | null,
  isVerified?: boolean | null
): ActiveMode {
  const account = resolveAccountType(accountType);

  // Verified store owners are strictly locked into OWNER operations mode inside the dashboard
  if ((account === 'OWNER' || account === 'ADMIN' || account === 'SUPER_ADMIN') && isVerified) {
    return 'OWNER';
  }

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

export type ShellBadge = 'Loading mode...' | 'Renter' | 'Owner' | 'Owner setup' | 'Admin';

/**
 * Formats user-facing header shell badge label based on account type, workspace state, and loading status.
 * Canonical policy:
 * - ADMIN / SUPER_ADMIN -> 'Admin'
 * - OWNER in OWNER_SETUP -> 'Owner setup'
 * - OWNER in OWNER_READY or preview -> 'Owner'
 * - RENTER -> 'Renter'
 * - Unresolved/loading -> 'Loading mode...'
 */
export function getShellRoleBadge(
  accountType?: string | null,
  workspaceState?: OwnerWorkspaceState | null,
  activeMode?: string | null,
  isUserLoaded?: boolean
): ShellBadge {
  if (isUserLoaded === false || !accountType) {
    return 'Loading mode...';
  }

  const account = resolveAccountType(accountType);
  if (account === 'ADMIN' || account === 'SUPER_ADMIN') {
    return 'Admin';
  }

  if (account === 'OWNER' || activeMode === 'OWNER') {
    if (workspaceState === 'OWNER_SETUP') {
      return 'Owner setup';
    }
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
    isVerified?: boolean | null;
    kycStatus?: string | null;
    listingCount?: number | null;
  } | null,
  pathname?: string | null,
  savedMode?: string | null
): Viewer {
  const isLoaded = Boolean(user && (user.id || user.role || user.userType));
  const accountType = resolveAccountType(user?.userType, user?.role);
  const isVerified = Boolean(user?.isVerified || (user as any)?.kycStatus === 'APPROVED' || (user as any)?.kyc_status === 'APPROVED');
  const activeMode = resolveActiveMode(accountType, pathname, savedMode, user?.activeMode, isVerified);
  const workspaceState = isLoaded 
    ? getOwnerWorkspaceState(accountType, isVerified, user?.listingCount)
    : 'OWNER_LOADING';
  // Admin accounts always resolve immediately to 'Admin'
  // When an owner is operating within the /owner or /dashboard route hierarchy, the shell badge resolves to 'Owner'
  // (or 'Owner setup' if the owner is explicitly in setup state)
  const shellBadge = (accountType === 'ADMIN' || accountType === 'SUPER_ADMIN')
    ? 'Admin'
    : ((pathname?.startsWith('/owner') || pathname?.startsWith('/dashboard')) && (accountType === 'OWNER' || activeMode === 'OWNER'))
    ? (workspaceState === 'OWNER_SETUP' ? 'Owner setup' : 'Owner')
    : getShellRoleBadge(accountType, workspaceState, activeMode, isLoaded);

  return {
    userId: user?.id,
    accountType,
    activeMode,
    workspaceState,
    shellBadge,
    isOwner: accountType === 'OWNER' || accountType === 'ADMIN' || accountType === 'SUPER_ADMIN',
    isVerified
  };
}
