'use client'

import React, { useState, useEffect } from 'react'
import { useRouter } from 'next/navigation'
import Link from 'next/link'
import { toast } from 'react-hot-toast'
import { Loader2, LogOut, RefreshCw, Store } from 'lucide-react'

import { useAuth } from '@/hooks/useAuth'
import { authService } from '@/services/auth'
import { VerifiedAddressField } from '@/components/maps/VerifiedAddressField'
import { validateVerifiedAddress } from '@/lib/addressValidation'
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
    success: 'bg-emerald-50 text-emerald-700 ring-1 ring-emerald-200',
    warning: 'bg-amber-50 text-amber-700 ring-1 ring-amber-200',
    neutral: 'bg-slate-100 text-slate-700 ring-1 ring-slate-200',
  }

  return (
    <span
      className={cx(
        'inline-flex items-center rounded-full px-2.5 py-1 text-[11px] font-semibold uppercase tracking-wide',
        styles[tone]
      )}
    >
      {children}
    </span>
  )
}

export default function ProfilePage() {
  const router = useRouter()
  const { user, updateUser, logout, isLoading: authLoading } = useAuth()
  const [profile, setProfile] = useState<Profile | null>(null)
  const [isLoading, setIsLoading] = useState(true)
  const [isSaving, setIsSaving] = useState(false)
  const [isSwitchingRole, setIsSwitchingRole] = useState(false)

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
    fetchProfile()
  }, [])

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
      landmark: addr.landmark || addr.addressLine2 || '',
      address_source: addr.source,
      is_address_verified: addr.isVerified,
    }))
  }

  const handleRoleSwitch = async (targetRole: 'owner' | 'renter') => {
    setIsSwitchingRole(true)
    try {
      const res = await fetch('/api/auth/switch-role', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ role: targetRole }),
      })
      const data = await res.json()
      if (!res.ok || data.error) {
        toast.error(data.error || 'Failed to switch role')
        return
      }

      localStorage.setItem('dashboard_mode', targetRole)
      toast.success(`Switched account mode to ${targetRole.toUpperCase()}!`)

      if (targetRole === 'owner') {
        window.location.href = '/owner'
      } else {
        window.location.href = '/dashboard'
      }
    } catch (err) {
      toast.error('Network error while switching role')
    } finally {
      setIsSwitchingRole(false)
    }
  }

  const handleSubmit = async (e: React.FormEvent) => {
    e.preventDefault()

    const isOwner = user?.role === 'OWNER' || user?.role === 'ADMIN' || user?.role === 'SUPER_ADMIN'

    if (formData.address || formData.city || formData.state || formData.pincode || isOwner) {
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
          requireVerification: isOwner,
          allowManualFallback: !isOwner,
        }
      )

      if (!validation.isValid) {
        toast.error(
          validation.error ||
            (isOwner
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
    } catch (error) {
      console.error('Update failed:', error)
      toast.error('Failed to update profile')
    } finally {
      setIsSaving(false)
    }
  }

  if (authLoading || isLoading) {
    return (
      <div className="flex flex-col items-center justify-center min-h-[400px] p-8">
        <Loader2 className="h-10 w-10 animate-spin mb-3 text-teal-700" />
        <p className="text-sm font-medium text-slate-600">Loading your profile settings...</p>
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

  const providerLabel = locationProvider === 'google' ? 'Google Maps Verified' : 'OpenStreetMap Fallback'

  const joinedSinceFormatted = profile?.createdAt
    ? new Date(profile.createdAt).toLocaleDateString('en-US', { month: 'long', year: 'numeric' })
    : 'May 2026'

  return (
    <div className="mx-auto w-full max-w-5xl px-4 py-6 md:px-6 lg:px-8">
      {/* ── HEADER ─────────────────────────────────────────────────── */}
      <div className="mb-6 flex flex-col gap-3 sm:flex-row sm:items-center sm:justify-between">
        <div>
          <h1 className="text-2xl font-semibold tracking-tight text-slate-900">Account Settings</h1>
          <p className="mt-1 text-sm text-slate-600">
            Manage your credentials, contact information, and verified address.
          </p>
        </div>

        {(profile?.userType === 'OWNER' || user?.role === 'OWNER') && (
          <Link
            href="/owner/profile"
            className="inline-flex h-10 items-center justify-center rounded-xl bg-slate-900 px-4 text-xs font-semibold text-white transition hover:bg-slate-800 shrink-0"
          >
            <Store className="w-3.5 h-3.5 mr-1.5" />
            Manage Store Profile & Location →
          </Link>
        )}
      </div>

      <form onSubmit={handleSubmit} className="space-y-4">
        {/* ── SECTION 1: PERSONAL DETAILS ──────────────────────────── */}
        <section className="rounded-2xl border border-slate-200 bg-white p-4 shadow-sm md:p-5">
          <div className="mb-4 flex flex-col gap-3 md:flex-row md:items-start md:justify-between">
            <div>
              <h2 className="text-lg font-semibold text-slate-900">Personal details</h2>
              <p className="mt-1 text-sm text-slate-500">Keep only the essentials here.</p>
            </div>

            <div className="flex flex-wrap gap-2">
              <StatusBadge tone="success">Email verified</StatusBadge>
              <StatusBadge tone={formData.phone ? 'success' : 'neutral'}>
                {formData.phone ? 'Phone verified' : 'Phone unverified'}
              </StatusBadge>
            </div>
          </div>

          <div className="grid grid-cols-1 gap-4 md:grid-cols-2">
            <div className="space-y-1.5">
              <label className="text-sm font-medium text-slate-700">Full Name</label>
              <input
                name="fullName"
                value={formData.fullName}
                onChange={handleInputChange}
                required
                className="h-11 w-full rounded-xl border border-slate-200 bg-slate-50 px-3 text-sm text-slate-900 outline-none transition focus:border-teal-600 focus:bg-white"
              />
            </div>

            <div className="space-y-1.5">
              <label className="text-sm font-medium text-slate-700">Phone Number</label>
              <input
                name="phone"
                value={formData.phone}
                onChange={handleInputChange}
                placeholder="+91 98765 43210"
                required
                className="h-11 w-full rounded-xl border border-slate-200 bg-slate-50 px-3 text-sm text-slate-900 outline-none transition focus:border-teal-600 focus:bg-white"
              />
            </div>

            <div className="space-y-1.5">
              <label className="text-sm font-medium text-slate-700">Email</label>
              <input
                value={profile?.email || ''}
                readOnly
                disabled
                className="h-11 w-full rounded-xl border border-slate-200 bg-slate-100/70 px-3 text-sm text-slate-500 outline-none cursor-not-allowed"
              />
            </div>

            <div className="grid grid-cols-2 gap-4">
              <div className="space-y-1.5">
                <label className="text-sm font-medium text-slate-700">Account Type</label>
                <input
                  value={profile?.userType || user?.role || 'Renter'}
                  readOnly
                  disabled
                  className="h-11 w-full rounded-xl border border-slate-200 bg-slate-100/70 px-3 text-sm text-slate-900 capitalize outline-none cursor-not-allowed font-medium"
                />
              </div>
              <div className="space-y-1.5">
                <label className="text-sm font-medium text-slate-700">Joined Since</label>
                <input
                  value={joinedSinceFormatted}
                  readOnly
                  disabled
                  className="h-11 w-full rounded-xl border border-slate-200 bg-slate-100/70 px-3 text-sm text-slate-900 outline-none cursor-not-allowed font-medium"
                />
              </div>
            </div>
          </div>
        </section>

        {/* ── SECTION 2: VERIFIED BASE LOCATION ─────────────────────── */}
        <section className="rounded-2xl border border-slate-200 bg-white p-4 shadow-sm md:p-5">
          <div className="mb-4 flex flex-col gap-3 md:flex-row md:items-start md:justify-between">
            <div>
              <h2 className="text-lg font-semibold text-slate-900">Verified base location</h2>
              <p className="mt-1 text-sm text-slate-500">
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

          <div className="mb-4">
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
              addressLabel="Locality / Address Line"
              addressPlaceholder="Search building, area, or landmark..."
            />
          </div>

          <div className="mt-4 grid grid-cols-1 gap-4 md:grid-cols-2">
            <div className="space-y-1.5">
              <label className="text-sm font-medium text-slate-700">Date of Birth</label>
              <input
                type="date"
                name="dateOfBirth"
                max={maxDobDate}
                value={formData.dateOfBirth}
                onChange={handleInputChange}
                className="h-11 w-full rounded-xl border border-slate-200 bg-slate-50 px-3 text-sm text-slate-900 outline-none transition focus:border-teal-600 focus:bg-white"
              />
            </div>
          </div>

          <div className="mt-6 flex flex-wrap items-center justify-end gap-3 pt-4 border-t border-slate-100">
            <button
              type="button"
              onClick={() => fetchProfile()}
              className="inline-flex h-10 items-center justify-center rounded-xl border border-slate-200 bg-white px-4 text-sm font-semibold text-slate-700 transition hover:bg-slate-50"
            >
              Cancel
            </button>
            <button
              type="submit"
              disabled={isSaving}
              className="inline-flex h-10 items-center justify-center rounded-xl bg-teal-700 px-5 text-sm font-semibold text-white transition hover:bg-teal-800 disabled:opacity-50"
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

      {/* ── ROLE SWITCHER & SESSION FOOTER ────────────────────────────── */}
      <section className="rounded-2xl border border-slate-200 bg-white p-4 shadow-sm md:p-5 mt-4">
        <div className="flex flex-col md:flex-row md:items-center md:justify-between gap-4">
          <div>
            <h3 className="text-base font-semibold text-slate-900 flex items-center gap-2">
              <RefreshCw className="w-4 h-4 text-teal-700" />
              Account Mode & Session
            </h3>
            <p className="mt-1 text-sm text-slate-500">
              Active Mode:{' '}
              <strong className="text-slate-900 uppercase">
                {profile?.userType || user?.role || 'RENTER'} MODE
              </strong>
            </p>
          </div>

          <div className="flex flex-wrap items-center gap-3">
            <button
              type="button"
              onClick={() => handleRoleSwitch(profile?.userType === 'OWNER' ? 'renter' : 'owner')}
              disabled={isSwitchingRole}
              className="inline-flex h-10 items-center justify-center rounded-xl border border-slate-200 bg-white px-4 text-sm font-semibold text-slate-800 transition hover:bg-slate-50 disabled:opacity-50"
            >
              {isSwitchingRole ? (
                <Loader2 className="w-4 h-4 animate-spin mr-2" />
              ) : profile?.userType === 'OWNER' ? (
                '🛒 Switch to Renter Mode'
              ) : (
                '🏪 Switch to Owner Mode'
              )}
            </button>

            <button
              type="button"
              onClick={() => {
                logout()
                router.push('/')
              }}
              className="inline-flex h-10 items-center justify-center rounded-xl bg-rose-50 text-rose-700 border border-rose-200 px-4 text-sm font-semibold transition hover:bg-rose-100"
            >
              <LogOut className="w-4 h-4 mr-1.5" />
              Sign Out
            </button>
          </div>
        </div>
      </section>
    </div>
  )
}
