'use client'

import React, { useState, useEffect } from 'react'
import { useRouter } from 'next/navigation'
import Link from 'next/link'
import { toast } from 'react-hot-toast'
import { 
  Loader2, 
  LogOut, 
  RefreshCw, 
  Store, 
  MapPin, 
  Navigation, 
  Search, 
  ArrowUpRight, 
  Link2,
  Calendar,
  User,
  Phone,
  Mail,
  Building,
  CheckCircle2,
  ShoppingBag,
  ShieldCheck,
  X,
  Sparkles,
  Check,
  ArrowRight,
  AlertCircle
} from 'lucide-react'

import { useAuth } from '@/hooks/useAuth'
import { useUserRole } from '@/hooks/useUserRole'
import { authService } from '@/services/auth'
import { getToken, setTokenCookie } from '@/lib/cookies'
import { safeStorage } from '@/lib/safeStorage'
import { VerifiedAddressField } from '@/components/maps/VerifiedAddressField'
import { validateVerifiedAddress } from '@/lib/addressValidation'
import { Skeleton } from '@/components/ui/Skeleton'
import type { Profile, VerifiedAddress } from '@/types'

function cx(...classes: Array<string | false | null | undefined>) {
  return classes.filter(Boolean).join(' ')
}

function StatusBadge({
  tone,
  children,
}: {
  tone: 'success' | 'warning' | 'neutral'
  children: React.ReactNode
}) {
  const styles = {
    success: 'bg-status-success-bg text-status-success-text ring-1 ring-status-success-border',
    warning: 'bg-status-warning-bg text-status-warning-text ring-1 ring-status-warning-border',
    neutral: 'bg-surface-subtle text-text-secondary ring-1 ring-border-subtle',
  }

  return (
    <span
      className={cx(
        'inline-flex items-center rounded-full px-2.5 py-1 text-xs font-semibold uppercase tracking-wide',
        styles[tone]
      )}
    >
      {children}
    </span>
  )
}

export default function ProfilePage() {
  const router = useRouter()
  const { user, token, updateUser, logout, isLoading: authLoading } = useAuth()
  const { isVerifiedOwner, isUnverifiedOwner, accountType, canSwitchToRenter, canSwitchToOwner } = useUserRole()
  const [profile, setProfile] = useState<Profile | null>(null)
  const isOwner = isVerifiedOwner || isUnverifiedOwner || accountType === 'OWNER' || accountType === 'ADMIN' || accountType === 'SUPER_ADMIN' || user?.role === 'OWNER' || profile?.userType === 'OWNER'
  const [isLoading, setIsLoading] = useState(true)
  const [isSaving, setIsSaving] = useState(false)
  const [isSwitchingRole, setIsSwitchingRole] = useState(false)
  const [showSwitchModal, setShowSwitchModal] = useState(false)
  const [targetRoleToSwitch, setTargetRoleToSwitch] = useState<'owner' | 'renter'>('owner')
  const [switchStep, setSwitchStep] = useState<number>(0)
  const [switchError, setSwitchError] = useState<string | null>(null)
  const [showAddressPicker, setShowAddressPicker] = useState(false)
  const [pinLink, setPinLink] = useState('')

  const [formData, setFormData] = useState({
    fullName: '',
    phone: '',
    address: '',
    city: '',
    state: '',
    pincode: '',
    formatted_address: '',
    place_id: '',
    latitude: null as number | null,
    longitude: null as number | null,
    locality: '',
    landmark: '',
    building: '',
    address_source: 'manual',
    is_address_verified: false,
    dateOfBirth: '',
  })

  const maxDobDate = (() => {
    const today = new Date()
    today.setFullYear(today.getFullYear() - 18)
    return today.toISOString().split('T')[0]
  })()

  useEffect(() => {
    if (!authLoading && !user) {
      router.push('/login?from=/dashboard/profile')
    }
  }, [authLoading, user, router])

  useEffect(() => {
    if (!authLoading && user) {
      fetchProfile()
    }
  }, [authLoading, user?.id])

  const fetchProfile = async () => {
    try {
      setIsLoading(true)
      const data = await authService.getProfile()
      setProfile(data)
      setFormData({
        fullName: data.fullName || '',
        phone: data.phone || '',
        address: data.address || '',
        city: data.city || '',
        state: data.state || '',
        pincode: data.pincode || '',
        formatted_address: data.formatted_address || '',
        place_id: data.place_id || '',
        latitude: data.latitude ?? null,
        longitude: data.longitude ?? null,
        locality: data.locality || '',
        landmark: data.landmark || '',
        building: data.building_name || (data as any).building || '',
        address_source: data.address_source || 'manual',
        is_address_verified: data.is_address_verified === true,
        dateOfBirth: data.dateOfBirth || '',
      })
    } catch (error) {
      console.error('Failed to fetch profile:', error)
      toast.error('Failed to load profile data')
    } finally {
      setIsLoading(false)
    }
  }

  const handleInputChange = (e: React.ChangeEvent<HTMLInputElement>) => {
    const { name, value } = e.target
    setFormData(prev => ({ ...prev, [name]: value }))
  }

  const handleAddressChange = (addr: VerifiedAddress) => {
    setFormData(prev => ({
      ...prev,
      address: addr.addressLine,
      city: addr.city,
      state: addr.state,
      pincode: addr.postalCode,
      formatted_address: addr.formattedAddress,
      place_id: addr.placeId,
      latitude: addr.lat || null,
      longitude: addr.lng || null,
      locality: addr.locality,
      landmark: addr.landmark || addr.addressLine2 || prev.landmark,
      address_source: addr.source,
      is_address_verified: addr.isVerified,
    }))
  }

  const openGoogleMaps = () => {
    const url =
      formData.latitude && formData.longitude
        ? `https://www.google.com/maps/search/?api=1&query=${formData.latitude},${formData.longitude}`
        : `https://www.google.com/maps/search/?api=1&query=${encodeURIComponent(
            formData.formatted_address || formData.address || `${formData.city}, ${formData.state}`
          )}`
    window.open(url, '_blank', 'noopener,noreferrer')
  }

  const handleSyncPinLink = async () => {
    if (!pinLink.trim()) return

    const coordMatch =
      pinLink.match(/(-?\d+\.\d+),\s*(-?\d+\.\d+)/) ||
      pinLink.match(/@(-?\d+\.\d+),(-?\d+\.\d+)/) ||
      pinLink.match(/q=(-?\d+\.\d+),(-?\d+\.\d+)/)

    if (coordMatch) {
      const lat = parseFloat(coordMatch[1])
      const lng = parseFloat(coordMatch[2])
      const tid = toast.loading('Syncing pin coordinates...')
      try {
        const res = await fetch('/api/location/reverse-geocode', {
          method: 'POST',
          headers: { 'Content-Type': 'application/json' },
          body: JSON.stringify({ lat, lng, source: 'autocomplete' }),
        })
        const json = await res.json().catch(() => ({}))
        toast.dismiss(tid)
        if (json.success && json.data) {
          handleAddressChange({
            addressLine: json.data.locality || json.data.formattedAddress,
            city: json.data.city,
            state: json.data.state,
            postalCode: json.data.postalCode,
            country: json.data.country || 'India',
            formattedAddress: json.data.formattedAddress,
            placeId: json.data.placeId || '',
            lat: json.data.lat,
            lng: json.data.lng,
            locality: json.data.locality,
            landmark: json.data.landmark || '',
            source: json.data.provider === 'google' ? 'autocomplete' : 'manual',
            trustLevel: json.data.confidence === 'high' ? 'HIGH_TRUST' : 'MODERATE_TRUST',
            isVerified: true,
          })
          toast.success('Location synced from Google Maps coordinates!')
          setPinLink('')
        } else {
          toast.error('Could not resolve address from coordinates.')
        }
      } catch {
        toast.dismiss(tid)
        toast.error('Network error syncing pin link.')
      }
    } else {
      toast.error('Paste valid coordinates or Google Maps link (e.g. 18.89018, 79.44623)')
    }
  }

  const handleRoleSwitch = async (targetRole: 'owner' | 'renter') => {
    if (isVerifiedOwner && targetRole === 'renter') {
      toast.error('Verified store owner accounts operate dedicated business operations consoles and cannot switch to renter mode.');
      return;
    }
    setIsSwitchingRole(true)
    setSwitchError(null)
    setSwitchStep(1) // Step 1: Updating account permissions in database...

    try {
      const activeToken = token || getToken();

      const res = await fetch('/api/auth/switch-role', {
        method: 'POST',
        headers: {
          'Content-Type': 'application/json',
          ...(activeToken ? { 'Authorization': `Bearer ${activeToken}` } : {}),
        },
        body: JSON.stringify({ role: targetRole }),
      })
      const data = await res.json().catch(() => ({}))
      if (!res.ok || data.error) {
        const errMsg = data.error || 'Failed to switch role';
        setSwitchError(errMsg);
        toast.error(errMsg);
        return;
      }

      setSwitchStep(2) // Step 2: Synchronizing credentials & session...

      const resolvedRole = (data.role || targetRole).toUpperCase()

      // Synchronously update in-memory user, profile, and local storage state in real time
      const updatedUser = {
        ...user,
        role: resolvedRole,
        userType: resolvedRole,
      }
      updateUser(updatedUser)
      setProfile(prev => prev ? { ...prev, role: resolvedRole as any, userType: resolvedRole as any } : prev)
      safeStorage.setItem('gorentals_user', JSON.stringify(updatedUser))
      localStorage.setItem('dashboard_mode', targetRole)

      // Short delay so the user visually sees Step 2 transition into Step 3
      await new Promise(r => setTimeout(r, 250));

      // 3. Transition to Step 3 and navigate smoothly to Dashboard
      setSwitchStep(3) // Step 3: Redirecting to Dashboard...
      toast.success(`Switched account mode to ${resolvedRole}!`)

      // Allow visual confirmation before navigation
      setTimeout(() => {
        router.push('/dashboard')
        router.refresh()
      }, 500)
    } catch (err: any) {
      const errMsg = err?.message || 'Network error while switching role';
      setSwitchError(errMsg);
      toast.error(errMsg);
    } finally {
      setIsSwitchingRole(false)
    }
  }

  const handleSubmit = async (e: React.FormEvent) => {
    e.preventDefault()

    const roleValue = String((user as any)?.userType || user?.role || '').replace(/^ROLE_/i, '').toUpperCase()
    const isOwnerAccount = roleValue === 'OWNER' || roleValue === 'ADMIN' || roleValue === 'SUPER_ADMIN'

    if (formData.address || formData.city || formData.state || formData.pincode || isOwnerAccount) {
      const validation = validateVerifiedAddress(
        {
          addressLine: formData.address,
          city: formData.city,
          state: formData.state,
          postalCode: formData.pincode,
          lat: formData.latitude || 0,
          lng: formData.longitude || 0,
          isVerified: formData.is_address_verified,
        },
        {
          requirePostalCode: true,
          requireVerification: isOwnerAccount,
          allowManualFallback: !isOwnerAccount,
        }
      )

      if (!validation.isValid) {
        toast.error(
          validation.error ||
            (isOwnerAccount
              ? 'Owners must provide a Google Maps verified address to list items.'
              : 'Please provide a valid address')
        )
        return
      }
    }

    try {
      setIsSaving(true)
      const data = await authService.updateProfile(formData)
      setProfile(data)

      if (user) {
        updateUser(data)
      }

      toast.success('Profile updated successfully!')
    } catch (error: unknown) {
      console.error('Update failed:', error)
      const errMsg = error instanceof Error ? error.message : 'Failed to update profile'
      toast.error(errMsg || 'Failed to update profile')
    } finally {
      setIsSaving(false)
    }
  }

  if (authLoading || isLoading) {
    return (
      <div className="mx-auto w-full max-w-5xl px-4 py-6 md:px-6 lg:px-8 space-y-6 animate-in fade-in duration-300">
        <div className="space-y-2">
          <Skeleton className="h-8 w-48 rounded-xl" />
          <Skeleton className="h-4 w-96 max-w-full rounded-md" />
        </div>
        <div className="rounded-2xl border border-border-subtle bg-surface-lowest p-6 space-y-5">
          <Skeleton className="h-6 w-36 rounded-lg" />
          <div className="grid grid-cols-1 md:grid-cols-2 gap-4">
            <Skeleton className="h-11 rounded-xl" />
            <Skeleton className="h-11 rounded-xl" />
            <Skeleton className="h-11 rounded-xl" />
            <Skeleton className="h-11 rounded-xl" />
          </div>
        </div>
        <div className="rounded-2xl border border-border-subtle bg-surface-lowest p-6 space-y-5">
          <Skeleton className="h-6 w-48 rounded-lg" />
          <Skeleton className="h-28 rounded-xl" />
        </div>
      </div>
    )
  }

  if (!user) {
    return null
  }

  const locationStatus: 'high' | 'medium' | 'low' =
    formData.is_address_verified && formData.latitude && formData.longitude
      ? 'high'
      : formData.city || formData.pincode
      ? 'medium'
      : 'low'

  const locationProvider: 'google' | 'nominatim' =
    formData.address_source === 'google' || formData.address_source === 'autocomplete'
      ? 'google'
      : 'nominatim'

  const statusLabel =
    locationStatus === 'high'
      ? 'High Precision'
      : locationStatus === 'medium'
      ? 'Approximate Area'
      : 'Approximate GPS'

  const statusTone =
    locationStatus === 'high' ? 'success' : locationStatus === 'medium' ? 'warning' : 'neutral'

  const providerLabel = locationProvider === 'google' ? 'Google Maps Verified' : 'GPS Triangulation'

  const joinedSinceFormatted = profile?.createdAt
    ? new Date(profile.createdAt).toLocaleDateString('en-US', { month: 'long', year: 'numeric' })
    : 'May 2026'

  const displayAddress =
    formData.formatted_address ||
    formData.address ||
    (formData.city ? `${formData.city}, ${formData.state || ''}` : 'No base address saved yet')

  const displayLocality = formData.locality || formData.address || '—'
  const displayCity = formData.city || '—'
  const displayState = formData.state || '—'
  const displayPincode = formData.pincode || '—'
  const displayLat = formData.latitude ?? null
  const displayLng = formData.longitude ?? null

  return (
    <div className="mx-auto w-full max-w-5xl px-4 py-6 md:px-6 lg:px-8 space-y-6">
      {/* ── PAGE TITLE HEADER ─────────────────────────────────────────── */}
      <div className="flex flex-col gap-3 sm:flex-row sm:items-center sm:justify-between">
        <div>
          <h1 className="text-2xl font-semibold tracking-tight text-text-primary">Account Settings</h1>
          <p className="mt-1 text-sm text-text-muted">
            Manage your credentials, contact information, and verified base address.
          </p>
        </div>

        {(profile?.userType === 'OWNER' || user?.role === 'OWNER') && (
          <Link
            href="/owner/profile"
            className="inline-flex h-10 items-center justify-center rounded-xl bg-brand-primary px-4 text-xs font-semibold text-text-inverse transition hover:bg-brand-hover shrink-0 shadow-sm"
          >
            <Store className="w-3.5 h-3.5 mr-1.5" />
            Manage Store Profile & Location →
          </Link>
        )}
      </div>

      <form onSubmit={handleSubmit} noValidate className="space-y-6">
        {/* ── 1. PERSONAL DETAILS SECTION ────────────────────────────── */}
        <section className="rounded-2xl border border-border-subtle bg-surface-lowest p-5 shadow-sm md:p-6 space-y-5">
          <div className="flex flex-col gap-3 md:flex-row md:items-start md:justify-between">
            <div>
              <h2 className="text-lg font-semibold text-text-primary">Personal details</h2>
              <p className="mt-0.5 text-sm text-text-muted">Keep only the essentials here.</p>
            </div>

            <div className="flex flex-wrap gap-2">
              {(() => {
                const emailConfirmed = Boolean(
                  (profile as any)?.emailConfirmedAt ||
                  (profile as any)?.email_confirmed_at ||
                  (profile as any)?.emailVerified ||
                  (user as any)?.emailConfirmedAt ||
                  (user as any)?.email_confirmed_at ||
                  profile?.isVerified
                );
                const phoneConfirmed = Boolean(
                  (profile as any)?.phoneConfirmedAt ||
                  (profile as any)?.phone_confirmed_at ||
                  (profile as any)?.phoneVerified ||
                  (profile as any)?.phone_verified ||
                  (user as any)?.phoneConfirmedAt ||
                  (user as any)?.phone_confirmed_at
                );
                return (
                  <>
                    <StatusBadge tone={emailConfirmed ? 'success' : 'warning'}>
                      {emailConfirmed ? 'Email verified' : 'Email unverified'}
                    </StatusBadge>
                    <StatusBadge tone={phoneConfirmed ? 'success' : 'warning'}>
                      {phoneConfirmed ? 'Phone verified' : 'Phone unverified'}
                    </StatusBadge>
                  </>
                );
              })()}
            </div>
          </div>

          <div className="grid grid-cols-1 gap-4 md:grid-cols-2">
            <div className="space-y-1.5">
              <label htmlFor="fullName" className="text-sm font-medium text-text-secondary">Full Name</label>
              <input
                id="fullName"
                name="fullName"
                value={formData.fullName}
                onChange={handleInputChange}
                required
                className="h-11 w-full rounded-xl border border-border-subtle bg-surface-subtle px-3.5 text-sm text-text-primary outline-none transition focus:border-brand-primary focus:bg-surface-lowest"
              />
            </div>

            <div className="space-y-1.5">
              <label htmlFor="phone" className="text-sm font-medium text-text-secondary">Phone Number</label>
              <input
                id="phone"
                name="phone"
                value={formData.phone}
                onChange={handleInputChange}
                placeholder="+91 98765 43210"
                required
                className="h-11 w-full rounded-xl border border-border-subtle bg-surface-subtle px-3.5 text-sm text-text-primary outline-none transition focus:border-brand-primary focus:bg-surface-lowest"
              />
            </div>

            <div className="space-y-1.5">
              <label htmlFor="email" className="text-sm font-medium text-text-secondary">Email</label>
              <input
                id="email"
                value={profile?.email || ''}
                readOnly
                disabled
                className="h-11 w-full rounded-xl border border-border-subtle bg-surface-subtle px-3.5 text-sm text-text-muted outline-none cursor-not-allowed"
              />
            </div>

            <div className="grid grid-cols-2 gap-4">
              <div className="space-y-1.5">
                <label htmlFor="accountType" className="text-sm font-medium text-text-secondary">Account Type</label>
                <input
                  id="accountType"
                  value={profile?.userType || user?.role || 'Renter'}
                  readOnly
                  disabled
                  className="h-11 w-full rounded-xl border border-border-subtle bg-surface-subtle px-3.5 text-sm text-text-primary capitalize outline-none cursor-not-allowed font-medium"
                />
              </div>
              <div className="space-y-1.5">
                <label htmlFor="joinedSince" className="text-sm font-medium text-text-secondary">Joined Since</label>
                <input
                  id="joinedSince"
                  value={joinedSinceFormatted}
                  readOnly
                  disabled
                  className="h-11 w-full rounded-xl border border-border-subtle bg-surface-subtle px-3.5 text-sm text-text-primary outline-none cursor-not-allowed font-medium"
                />
              </div>
            </div>

            <div className="space-y-1.5 md:col-span-2">
              <label htmlFor="dateOfBirth" className="text-sm font-medium text-text-secondary">Date of Birth</label>
              <input
                id="dateOfBirth"
                type="date"
                name="dateOfBirth"
                max={maxDobDate}
                value={formData.dateOfBirth}
                onChange={handleInputChange}
                className="h-11 w-full rounded-xl border border-border-subtle bg-surface-subtle px-3.5 text-sm text-text-primary outline-none transition focus:border-brand-primary focus:bg-surface-lowest"
              />
            </div>
          </div>
        </section>

        {/* ── 2. VERIFIED BASE LOCATION SECTION ──────────────────────── */}
        <section className="rounded-2xl border border-border-subtle bg-surface-lowest p-5 shadow-sm md:p-6 space-y-5">
          <div className="flex flex-col gap-3 md:flex-row md:items-start md:justify-between">
            <div>
              <h2 className="text-lg font-semibold text-text-primary">Verified base location</h2>
              <p className="text-sm text-text-muted mt-0.5">
                Simpler, tighter, and easier to scan on your GoRentls account.
              </p>
            </div>

            <div className="flex flex-wrap gap-2">
              <StatusBadge tone={statusTone}>{statusLabel}</StatusBadge>
              <StatusBadge tone={locationProvider === 'google' ? 'success' : 'neutral'}>
                {providerLabel}
              </StatusBadge>
            </div>
          </div>

          {/* Compact Location Summary Metadata Grid */}
          <div className="rounded-xl bg-surface-subtle border border-border-subtle p-4 space-y-3">
            <div className="flex items-center justify-between">
              {formData.is_address_verified &&
              (formData.latitude != null && formData.longitude != null ||
                Boolean(formData.formatted_address || formData.address)) ? (
                <span className="inline-flex items-center gap-1.5 text-sm font-medium text-emerald-700">
                  <MapPin className="w-4 h-4 text-emerald-600" /> Verified ✓
                </span>
              ) : (
                <span className="inline-flex items-center gap-1.5 text-sm font-medium text-amber-700">
                  <MapPin className="w-4 h-4 text-amber-600" /> Location unverified
                </span>
              )}
              <button
                type="button"
                onClick={() => setShowAddressPicker(!showAddressPicker)}
                className="text-sm font-medium text-brand-primary hover:underline transition"
              >
                {showAddressPicker ? 'Hide Search' : 'Change'}
              </button>
            </div>

            <p className="text-sm text-text-primary leading-relaxed font-medium">{displayAddress}</p>

            <div className="grid grid-cols-2 sm:grid-cols-4 gap-3 pt-2 text-xs">
              <div>
                <p className="text-text-muted uppercase tracking-wide font-medium">Locality</p>
                <p className="text-text-primary font-semibold mt-0.5">{displayLocality}</p>
              </div>
              <div>
                <p className="text-text-muted uppercase tracking-wide font-medium">City</p>
                <p className="text-text-primary font-semibold mt-0.5">{displayCity}</p>
              </div>
              <div>
                <p className="text-text-muted uppercase tracking-wide font-medium">State</p>
                <p className="text-text-primary font-semibold mt-0.5">{displayState}</p>
              </div>
              <div>
                <p className="text-text-muted uppercase tracking-wide font-medium">Pincode</p>
                <p className="text-text-primary font-semibold mt-0.5">{displayPincode}</p>
              </div>
            </div>

            <p className="text-xs text-text-muted pt-1">
              Coordinates: {displayLat && displayLng ? `${displayLat}, ${displayLng}` : 'Not set'}
            </p>
          </div>

          {/* Interactive Search Picker Drawer (When "Change" is clicked) */}
          {showAddressPicker && (
            <div className="p-4 rounded-xl border border-brand-300 bg-brand-50/20 animate-in fade-in zoom-in-95 duration-150 space-y-3">
              <div className="flex items-center justify-between">
                <span className="text-xs font-bold text-text-secondary uppercase tracking-wider">Edit & Verify Address</span>
                <button
                  type="button"
                  onClick={() => setShowAddressPicker(false)}
                  className="text-xs font-bold text-brand-primary hover:underline px-2 py-1"
                >
                  Done
                </button>
              </div>
              <VerifiedAddressField
                value={{
                  addressLine: formData.address,
                  city: formData.city,
                  state: formData.state,
                  postalCode: formData.pincode,
                  formattedAddress: formData.formatted_address,
                  placeId: formData.place_id,
                  lat: formData.latitude || 0,
                  lng: formData.longitude || 0,
                  locality: formData.locality,
                  landmark: formData.landmark,
                  source: (formData.address_source as any) || 'manual',
                  isVerified: formData.is_address_verified,
                }}
                onChange={handleAddressChange}
                requirePostalCode={true}
                showDetectLocation={true}
                alwaysShowDetect={true}
                addressLabel="Search New Address"
                addressPlaceholder="Search building, area, or landmark..."
              />
            </div>
          )}

          {/* Location Action Buttons */}
          <div className="flex flex-wrap gap-3">
            <button
              type="button"
              onClick={() => setShowAddressPicker(true)}
              className="inline-flex items-center gap-2 px-4 py-2.5 rounded-xl bg-brand-primary text-text-inverse text-sm font-medium hover:bg-brand-hover transition shadow-sm"
            >
              <Navigation className="w-4 h-4" /> Use My Current Location
            </button>
            <button
              type="button"
              onClick={() => setShowAddressPicker(!showAddressPicker)}
              className="inline-flex items-center gap-2 px-4 py-2.5 rounded-xl border border-border-default text-text-secondary text-sm font-medium hover:bg-surface-subtle transition"
            >
              <Search className="w-4 h-4" /> Search a different address
            </button>
          </div>

          {/* ── GOOGLE MAPS CTA CARD (Replaces blank space area) ──────── */}
          <button
            type="button"
            onClick={openGoogleMaps}
            className="w-full text-left rounded-xl border border-border-subtle bg-surface-lowest p-4 flex items-center justify-between hover:border-brand-300 hover:shadow-md transition group"
          >
            <div className="flex items-start gap-3">
              <div className="rounded-full bg-brand-50 p-2 shrink-0 text-brand-primary">
                <MapPin className="w-4 h-4" />
              </div>
              <div>
                <p className="text-sm font-semibold text-text-primary">
                  Pick exact spot in Google Maps
                </p>
                <p className="text-xs text-text-muted mt-0.5">
                  Open Google Maps to drop or refine your pin for exact pickup and return.
                </p>
              </div>
            </div>
            <ArrowUpRight className="w-4 h-4 text-brand-primary group-hover:translate-x-0.5 group-hover:-translate-y-0.5 transition shrink-0 ml-2" />
          </button>

          {/* ── SHARED PIN LINK SYNC INPUT ────────────────────────────── */}
          <div className="flex items-center gap-2 pt-1">
            <Link2 className="w-3.5 h-3.5 text-text-muted shrink-0" />
            <input
              value={pinLink}
              onChange={(e) => setPinLink(e.target.value)}
              placeholder="Paste shared Google Maps pin link or coordinates (e.g. 18.89018, 79.44623)"
              className="flex-1 text-xs border border-border-subtle bg-surface-subtle rounded-lg px-3 py-2 text-text-primary placeholder:text-text-muted focus:outline-none focus:ring-2 focus:ring-brand-500 transition"
            />
            <button
              type="button"
              onClick={handleSyncPinLink}
              className="text-xs font-semibold text-brand-primary hover:underline px-3 py-2 rounded-lg hover:bg-surface-subtle transition"
            >
              Sync
            </button>
          </div>
        </section>

        {/* ── 3. UNIT & BUILDING DETAILS SECTION ──────────────────────── */}
        <section className="rounded-2xl border border-border-subtle bg-surface-lowest p-5 shadow-sm md:p-6 space-y-5">
          <div>
            <h2 className="text-lg font-semibold text-text-primary">Unit & Building Details</h2>
            <p className="text-sm text-text-muted mt-0.5">
              Add precise door number and landmark so delivery drivers can find you in 30 seconds.
            </p>
          </div>

          <div className="grid grid-cols-1 gap-4 md:grid-cols-2">
            <div className="space-y-1.5">
              <label htmlFor="address" className="text-sm font-medium text-text-secondary">Flat / Door / Shop / Floor No.</label>
              <input
                id="address"
                name="address"
                value={formData.address}
                onChange={handleInputChange}
                placeholder="e.g. Flat 402, 4th Floor"
                className="h-11 w-full rounded-xl border border-border-subtle bg-surface-subtle px-3.5 text-sm text-text-primary outline-none transition focus:border-brand-primary focus:bg-surface-lowest"
              />
            </div>

            <div className="space-y-1.5">
              <label htmlFor="building" className="text-sm font-medium text-text-secondary">Building / Apartment / Complex Name</label>
              <input
                id="building"
                name="building"
                value={formData.building}
                onChange={handleInputChange}
                placeholder="e.g. Signature Towers"
                className="h-11 w-full rounded-xl border border-border-subtle bg-surface-subtle px-3.5 text-sm text-text-primary outline-none transition focus:border-brand-primary focus:bg-surface-lowest"
              />
            </div>

            <div className="space-y-1.5 md:col-span-2">
              <label htmlFor="landmark" className="text-sm font-medium text-text-secondary">Nearby Landmark</label>
              <input
                id="landmark"
                name="landmark"
                value={formData.landmark}
                onChange={handleInputChange}
                placeholder="e.g. Opposite Metro Pillar 140"
                className="h-11 w-full rounded-xl border border-border-subtle bg-surface-subtle px-3.5 text-sm text-text-primary outline-none transition focus:border-brand-primary focus:bg-surface-lowest"
              />
            </div>

            <div className="space-y-1.5">
              <label htmlFor="city" className="text-sm font-medium text-text-secondary">City</label>
              <input
                id="city"
                name="city"
                value={formData.city}
                onChange={handleInputChange}
                className="h-11 w-full rounded-xl border border-border-subtle bg-surface-subtle px-3.5 text-sm text-text-primary outline-none transition focus:border-brand-primary focus:bg-surface-lowest"
              />
            </div>

            <div className="space-y-1.5">
              <label htmlFor="state" className="text-sm font-medium text-text-secondary">State</label>
              <input
                id="state"
                name="state"
                value={formData.state}
                onChange={handleInputChange}
                className="h-11 w-full rounded-xl border border-border-subtle bg-surface-subtle px-3.5 text-sm text-text-primary outline-none transition focus:border-brand-primary focus:bg-surface-lowest"
              />
            </div>

            <div className="space-y-1.5 md:col-span-2">
              <label htmlFor="pincode" className="text-sm font-medium text-text-secondary">Pincode</label>
              <input
                id="pincode"
                name="pincode"
                value={formData.pincode}
                onChange={handleInputChange}
                placeholder="e.g. 504208"
                className="h-11 w-full rounded-xl border border-border-subtle bg-surface-subtle px-3.5 text-sm text-text-primary outline-none transition focus:border-brand-primary focus:bg-surface-lowest"
              />
            </div>
          </div>

          <div className="flex flex-wrap items-center justify-end gap-3 pt-4 border-t border-border-subtle">
            <button
              type="button"
              onClick={() => fetchProfile()}
              className="inline-flex h-10 items-center justify-center rounded-xl border border-border-default bg-surface-lowest px-4 text-sm font-semibold text-text-secondary transition hover:bg-surface-subtle"
            >
              Cancel
            </button>
            <button
              type="submit"
              disabled={isSaving}
              className="inline-flex h-10 items-center justify-center rounded-xl bg-brand-primary px-5 text-sm font-semibold text-text-inverse transition hover:bg-brand-hover disabled:opacity-50 shadow-sm"
            >
              {isSaving ? (
                <>
                  <Loader2 className="w-4 h-4 mr-2 animate-spin" />
                  Saving changes...
                </>
              ) : (
                'Save changes'
              )}
            </button>
          </div>
        </section>
      </form>

      {/* ── 4. ACCOUNT MODE & SESSION FOOTER ────────────────────────── */}
      <section className="rounded-2xl border border-border-subtle bg-surface-lowest p-5 shadow-sm md:p-6">
        <div className="flex flex-col md:flex-row md:items-center md:justify-between gap-4">
          <div>
            <h3 className="text-base font-semibold text-text-primary flex items-center gap-2">
              <RefreshCw className="w-4 h-4 text-brand-primary" />
              Account Mode & Session
            </h3>
            <p className="mt-1 text-sm text-text-muted">
              Active Mode:{' '}
              <strong className="text-text-primary uppercase">
                {profile?.userType || user?.role || 'RENTER'} MODE
              </strong>
            </p>
          </div>

          <div className="flex flex-wrap items-center gap-3">
            {isOwner ? (
              <div className="flex flex-wrap items-center gap-2">
                <span className="inline-flex h-10 items-center px-4 rounded-xl bg-emerald-50 dark:bg-emerald-950/30 text-emerald-700 dark:text-emerald-300 border border-emerald-200 dark:border-emerald-800 text-xs font-bold gap-1.5 shadow-xs">
                  <ShieldCheck className="w-4 h-4" />
                  {isVerifiedOwner ? 'Verified Store Operations Console' : 'Store Setup Operations'}
                </span>
                <Link
                  href="/dashboard"
                  className="inline-flex h-10 items-center justify-center rounded-xl bg-brand-primary px-4 text-xs font-bold text-white transition hover:bg-brand-hover shadow-xs gap-1.5"
                >
                  <Store className="w-3.5 h-3.5" />
                  Open Command Center
                  <ArrowRight className="w-3.5 h-3.5" />
                </Link>
                <Link
                  href="/dashboard/payouts"
                  className="inline-flex h-10 items-center justify-center rounded-xl border border-border-default bg-surface-lowest px-4 text-xs font-bold text-text-primary transition hover:bg-surface-subtle shadow-xs gap-1.5"
                >
                  Payout & Bank Settings
                  <ArrowRight className="w-3.5 h-3.5" />
                </Link>
                {canSwitchToRenter && (
                  <button
                    type="button"
                    onClick={() => {
                      setTargetRoleToSwitch('renter');
                      setSwitchError(null);
                      setSwitchStep(0);
                      setShowSwitchModal(true);
                    }}
                    disabled={isSwitchingRole}
                    className="inline-flex h-10 items-center justify-center rounded-xl border border-border-default bg-surface-lowest px-4 text-sm font-semibold text-text-secondary transition hover:bg-surface-subtle disabled:opacity-50 shadow-xs cursor-pointer gap-1.5"
                  >
                    <RefreshCw className="w-4 h-4" />
                    Switch to Renter Mode
                  </button>
                )}
              </div>
            ) : (
              canSwitchToOwner && (
                <button
                  type="button"
                  onClick={() => {
                    setTargetRoleToSwitch('owner');
                    setSwitchError(null);
                    setSwitchStep(0);
                    setShowSwitchModal(true);
                  }}
                  disabled={isSwitchingRole}
                  className="inline-flex h-10 items-center justify-center rounded-xl border border-brand-primary/40 bg-brand-50/50 dark:bg-brand-950/20 px-4 text-sm font-semibold text-brand-primary transition hover:bg-brand-primary hover:text-white disabled:opacity-50 shadow-xs cursor-pointer"
                >
                  <Store className="w-4 h-4 mr-1.5" />
                  Switch to Owner Mode
                </button>
              )
            )}

            <button
              type="button"
              onClick={() => {
                logout()
                router.push('/')
              }}
              className="inline-flex h-10 items-center justify-center rounded-xl bg-status-error-bg text-status-error-text border border-status-error-border px-4 text-sm font-semibold transition hover:bg-status-error-bg/80"
            >
              <LogOut className="w-4 h-4 mr-1.5" />
              Sign Out
            </button>
          </div>
        </div>
      </section>

      {/* ── 5. ACCOUNT MODE SWITCH MODAL ────────────────────────── */}
      {showSwitchModal && (
        <div
          role="dialog"
          aria-modal="true"
          className="fixed inset-0 z-[300] flex items-center justify-center p-4 bg-black/60 backdrop-blur-xs overflow-y-auto animate-in fade-in duration-200"
          onClick={(e) => {
            if (e.target === e.currentTarget && !isSwitchingRole) {
              setShowSwitchModal(false);
            }
          }}
        >
          <div className="relative w-full max-w-lg my-auto max-h-[85vh] flex flex-col rounded-3xl border border-border-subtle bg-surface-lowest dark:bg-slate-900 shadow-2xl animate-in zoom-in-95 duration-200">
            {/* Close button */}
            {!isSwitchingRole && (
              <button
                type="button"
                onClick={() => setShowSwitchModal(false)}
                className="absolute top-5 right-5 p-2 rounded-xl text-text-muted hover:text-text-primary hover:bg-surface-subtle transition cursor-pointer z-10"
                aria-label="Close modal"
              >
                <X className="w-5 h-5" />
              </button>
            )}

            {/* Header */}
            <div className="p-6 sm:p-8 pb-3 shrink-0">
              <div className="flex items-start gap-4">
                <div className="w-12 h-12 rounded-2xl bg-brand-50 dark:bg-brand-950/40 text-brand-primary flex items-center justify-center shrink-0 border border-brand-200/40 shadow-xs">
                  {targetRoleToSwitch === 'owner' ? <Store className="w-6 h-6" /> : <RefreshCw className="w-6 h-6" />}
                </div>
                <div>
                  <div className="inline-flex items-center gap-1.5 px-2.5 py-0.5 rounded-full bg-brand-50 dark:bg-brand-950/40 text-brand-primary text-xs font-bold uppercase tracking-wider mb-1">
                    <Sparkles className="w-3.5 h-3.5" />
                    {targetRoleToSwitch === 'owner' ? 'Account Elevation' : 'Workspace Transition'}
                  </div>
                  <h2 className="text-xl sm:text-2xl font-black text-text-primary">
                    {targetRoleToSwitch === 'owner' ? 'Activate Store Owner Mode' : 'Switch to Renter Mode'}
                  </h2>
                  <p className="text-xs sm:text-sm text-text-secondary mt-1">
                    {targetRoleToSwitch === 'owner'
                      ? 'Transition your account from Renter to a verified Fleet Operator & Vehicle Host.'
                      : 'Transition your active session to search, browse, and book vehicles from other operators.'}
                  </p>
                </div>
              </div>
            </div>

            {/* Scrollable Body */}
            <div className="flex-1 overflow-y-auto px-6 sm:px-8 space-y-4 pr-3">
              {/* Wireframe Preview Cards */}
              <div className="space-y-3 bg-surface-subtle/60 dark:bg-slate-800/40 p-4 rounded-2xl border border-border-subtle">
                <p className="text-xs font-bold uppercase tracking-wider text-text-muted">
                  {targetRoleToSwitch === 'owner' ? 'What unlocks in Owner Mode:' : 'Your store data is safely preserved:'}
                </p>
                <div className="space-y-2.5 text-xs text-text-secondary">
                  {targetRoleToSwitch === 'owner' ? (
                    <>
                      <div className="flex items-start gap-2.5">
                        <div className="mt-0.5 w-4 h-4 rounded-full bg-emerald-100 dark:bg-emerald-950/50 text-emerald-600 flex items-center justify-center shrink-0">
                          <Check className="w-3 h-3 stroke-[3]" />
                        </div>
                        <div>
                          <strong className="text-text-primary">Owner Command Center:</strong> Access inventory analytics, booking approvals, and store configuration.
                        </div>
                      </div>
                      <div className="flex items-start gap-2.5">
                        <div className="mt-0.5 w-4 h-4 rounded-full bg-emerald-100 dark:bg-emerald-950/50 text-emerald-600 flex items-center justify-center shrink-0">
                          <Check className="w-3 h-3 stroke-[3]" />
                        </div>
                        <div>
                          <strong className="text-text-primary">List & Monetize Travel Fleet:</strong> Upload commercial cars, bikes, vans, tempo travellers, and buses with customizable daily rates.
                        </div>
                      </div>
                      <div className="flex items-start gap-2.5">
                        <div className="mt-0.5 w-4 h-4 rounded-full bg-emerald-100 dark:bg-emerald-950/50 text-emerald-600 flex items-center justify-center shrink-0">
                          <Check className="w-3 h-3 stroke-[3]" />
                        </div>
                        <div>
                          <strong className="text-text-primary">Automated Escrow Payouts:</strong> Direct bank account or UPI payouts secured by Razorpay & GoRentls.
                        </div>
                      </div>
                    </>
                  ) : (
                    <>
                      <div className="flex items-start gap-2.5">
                        <div className="mt-0.5 w-4 h-4 rounded-full bg-emerald-100 dark:bg-emerald-950/50 text-emerald-600 flex items-center justify-center shrink-0">
                          <Check className="w-3 h-3 stroke-[3]" />
                        </div>
                        <div>
                          <strong className="text-text-primary">Store Listings Preserved:</strong> All your published and draft listings remain safely saved and untouched.
                        </div>
                      </div>
                      <div className="flex items-start gap-2.5">
                        <div className="mt-0.5 w-4 h-4 rounded-full bg-emerald-100 dark:bg-emerald-950/50 text-emerald-600 flex items-center justify-center shrink-0">
                          <Check className="w-3 h-3 stroke-[3]" />
                        </div>
                        <div>
                          <strong className="text-text-primary">KYC Progress Retained:</strong> Your identity and business verification progress is securely retained in our compliance database.
                        </div>
                      </div>
                      <div className="flex items-start gap-2.5">
                        <div className="mt-0.5 w-4 h-4 rounded-full bg-emerald-100 dark:bg-emerald-950/50 text-emerald-600 flex items-center justify-center shrink-0">
                          <Check className="w-3 h-3 stroke-[3]" />
                        </div>
                        <div>
                          <strong className="text-text-primary">Order & Payout History:</strong> All current and past booking orders, customer messages, and escrow records remain intact.
                        </div>
                      </div>
                    </>
                  )}
                </div>
              </div>

              {/* Target Destination Callout */}
              <div className="p-3.5 rounded-2xl bg-brand-50/70 dark:bg-brand-950/30 border border-brand-200/50 text-xs text-brand-primary flex items-center justify-between gap-3">
                <div className="flex items-center gap-2">
                  <ArrowRight className="w-4 h-4 shrink-0" />
                  <span>
                    Destination after switch: <strong>{targetRoleToSwitch === 'owner' ? 'Owner Command Center (/dashboard)' : 'Renter Dashboard (/dashboard)'}</strong>
                  </span>
                </div>
              </div>

              {/* Step-by-step progress when switching */}
              {isSwitchingRole && (
                <div className="p-4 rounded-2xl bg-surface-subtle dark:bg-slate-800 border border-border-subtle space-y-2">
                  <div className="flex items-center gap-2 text-xs font-bold text-brand-primary">
                    <Loader2 className="w-4 h-4 animate-spin shrink-0" />
                    <span>
                      {switchStep === 1 && `Step 1/3: Updating database permissions to ${targetRoleToSwitch.toUpperCase()}...`}
                      {switchStep === 2 && 'Step 2/3: Synchronizing session credentials...'}
                      {switchStep >= 3 && `Step 3/3: Redirecting to ${targetRoleToSwitch === 'owner' ? 'Owner Command Center' : 'Renter Dashboard'}...`}
                    </span>
                  </div>
                  <div className="w-full bg-surface-lowest rounded-full h-1.5 overflow-hidden">
                    <div
                      className="bg-brand-primary h-full transition-all duration-300"
                      style={{ width: `${(switchStep / 3) * 100}%` }}
                    />
                  </div>
                </div>
              )}

              {/* Error display */}
              {switchError && (
                <div className="p-3.5 rounded-2xl bg-status-error-bg text-status-error-text border border-status-error-border text-xs flex items-start gap-2.5">
                  <AlertCircle className="w-4 h-4 shrink-0 mt-0.5" />
                  <div>
                    <strong className="font-bold">Switch Failed:</strong> {switchError}
                  </div>
                </div>
              )}
            </div>

            {/* Pinned Modal Actions */}
            <div className="p-4 sm:p-6 border-t border-border-subtle shrink-0 flex flex-col-reverse sm:flex-row items-center justify-end gap-3 bg-surface-lowest dark:bg-slate-900 rounded-b-3xl">
              <button
                type="button"
                onClick={() => setShowSwitchModal(false)}
                disabled={isSwitchingRole}
                className="w-full sm:w-auto inline-flex h-11 items-center justify-center rounded-xl border border-border-default bg-surface-lowest px-5 text-sm font-semibold text-text-secondary transition hover:bg-surface-subtle disabled:opacity-50 cursor-pointer min-h-[44px]"
              >
                Cancel
              </button>
              <button
                type="button"
                onClick={() => handleRoleSwitch(targetRoleToSwitch)}
                disabled={isSwitchingRole}
                className="w-full sm:w-auto inline-flex h-11 items-center justify-center rounded-xl bg-brand-primary px-6 text-sm font-bold text-white transition hover:bg-brand-hover disabled:opacity-50 shadow-sm gap-2 cursor-pointer min-h-[44px]"
              >
                {isSwitchingRole ? (
                  <>
                    <Loader2 className="w-4 h-4 animate-spin" />
                    {targetRoleToSwitch === 'owner' ? 'Activating Owner Mode...' : 'Switching to Renter Mode...'}
                  </>
                ) : (
                  <>
                    {targetRoleToSwitch === 'owner' ? <Store className="w-4 h-4" /> : <RefreshCw className="w-4 h-4" />}
                    Confirm & Switch to {targetRoleToSwitch === 'owner' ? 'Owner Mode' : 'Renter Mode'}
                  </>
                )}
              </button>
            </div>
          </div>
        </div>
      )}
    </div>
  )
}

