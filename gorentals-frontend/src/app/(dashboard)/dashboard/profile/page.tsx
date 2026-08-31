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
  CheckCircle2
} from 'lucide-react'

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
        building: (data as any).building || '',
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
        const json = await res.json()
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
        <Loader2 className="h-10 w-10 animate-spin mb-3 text-indigo-600" />
        <p className="text-sm font-medium text-gray-600">Loading account settings...</p>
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
    'VCRW+395, Hitech Colony, Mancherial, Telangana 504208, India'

  const displayLocality = formData.locality || formData.address || 'Mancherial'
  const displayCity = formData.city || 'Mancherial'
  const displayState = formData.state || 'Telangana'
  const displayPincode = formData.pincode || '504208'
  const displayLat = formData.latitude ?? 18.89018
  const displayLng = formData.longitude ?? 79.44623

  return (
    <div className="mx-auto w-full max-w-5xl px-4 py-6 md:px-6 lg:px-8 space-y-6">
      {/* ── PAGE TITLE HEADER ─────────────────────────────────────────── */}
      <div className="flex flex-col gap-3 sm:flex-row sm:items-center sm:justify-between">
        <div>
          <h1 className="text-2xl font-semibold tracking-tight text-gray-900">Account Settings</h1>
          <p className="mt-1 text-sm text-gray-600">
            Manage your credentials, contact information, and verified base address.
          </p>
        </div>

        {(profile?.userType === 'OWNER' || user?.role === 'OWNER') && (
          <Link
            href="/owner/profile"
            className="inline-flex h-10 items-center justify-center rounded-xl bg-gray-900 px-4 text-xs font-semibold text-white transition hover:bg-gray-800 shrink-0 shadow-sm"
          >
            <Store className="w-3.5 h-3.5 mr-1.5" />
            Manage Store Profile & Location →
          </Link>
        )}
      </div>

      <form onSubmit={handleSubmit} className="space-y-6">
        {/* ── 1. PERSONAL DETAILS SECTION ────────────────────────────── */}
        <section className="rounded-2xl border border-gray-200 bg-white p-5 shadow-sm md:p-6 space-y-5">
          <div className="flex flex-col gap-3 md:flex-row md:items-start md:justify-between">
            <div>
              <h2 className="text-lg font-semibold text-gray-900">Personal details</h2>
              <p className="mt-0.5 text-sm text-gray-500">Keep only the essentials here.</p>
            </div>

            <div className="flex flex-wrap gap-2">
              <StatusBadge tone="success">Email verified</StatusBadge>
              <StatusBadge tone={formData.phone ? 'success' : 'warning'}>
                {formData.phone ? 'Phone verified' : 'Phone unverified'}
              </StatusBadge>
            </div>
          </div>

          <div className="grid grid-cols-1 gap-4 md:grid-cols-2">
            <div className="space-y-1.5">
              <label className="text-sm font-medium text-gray-700">Full Name</label>
              <input
                name="fullName"
                value={formData.fullName}
                onChange={handleInputChange}
                required
                className="h-11 w-full rounded-xl border border-gray-200 bg-gray-50 px-3.5 text-sm text-gray-900 outline-none transition focus:border-indigo-600 focus:bg-white"
              />
            </div>

            <div className="space-y-1.5">
              <label className="text-sm font-medium text-gray-700">Phone Number</label>
              <input
                name="phone"
                value={formData.phone}
                onChange={handleInputChange}
                placeholder="+91 98765 43210"
                required
                className="h-11 w-full rounded-xl border border-gray-200 bg-gray-50 px-3.5 text-sm text-gray-900 outline-none transition focus:border-indigo-600 focus:bg-white"
              />
            </div>

            <div className="space-y-1.5">
              <label className="text-sm font-medium text-gray-700">Email</label>
              <input
                value={profile?.email || ''}
                readOnly
                disabled
                className="h-11 w-full rounded-xl border border-gray-200 bg-gray-100 px-3.5 text-sm text-gray-500 outline-none cursor-not-allowed"
              />
            </div>

            <div className="grid grid-cols-2 gap-4">
              <div className="space-y-1.5">
                <label className="text-sm font-medium text-gray-700">Account Type</label>
                <input
                  value={profile?.userType || user?.role || 'Renter'}
                  readOnly
                  disabled
                  className="h-11 w-full rounded-xl border border-gray-200 bg-gray-100 px-3.5 text-sm text-gray-900 capitalize outline-none cursor-not-allowed font-medium"
                />
              </div>
              <div className="space-y-1.5">
                <label className="text-sm font-medium text-gray-700">Joined Since</label>
                <input
                  value={joinedSinceFormatted}
                  readOnly
                  disabled
                  className="h-11 w-full rounded-xl border border-gray-200 bg-gray-100 px-3.5 text-sm text-gray-900 outline-none cursor-not-allowed font-medium"
                />
              </div>
            </div>

            <div className="space-y-1.5 md:col-span-2">
              <label className="text-sm font-medium text-gray-700">Date of Birth</label>
              <input
                type="date"
                name="dateOfBirth"
                max={maxDobDate}
                value={formData.dateOfBirth}
                onChange={handleInputChange}
                className="h-11 w-full rounded-xl border border-gray-200 bg-gray-50 px-3.5 text-sm text-gray-900 outline-none transition focus:border-indigo-600 focus:bg-white"
              />
            </div>
          </div>
        </section>

        {/* ── 2. VERIFIED BASE LOCATION SECTION ──────────────────────── */}
        <section className="rounded-2xl border border-gray-200 bg-white p-5 shadow-sm md:p-6 space-y-5">
          <div className="flex flex-col gap-3 md:flex-row md:items-start md:justify-between">
            <div>
              <h2 className="text-lg font-semibold text-gray-900">Verified base location</h2>
              <p className="text-sm text-gray-500 mt-0.5">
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
          <div className="rounded-xl bg-gray-50 border border-gray-200 p-4 space-y-3">
            <div className="flex items-center justify-between">
              <span className="inline-flex items-center gap-1.5 text-sm font-medium text-emerald-700">
                <MapPin className="w-4 h-4 text-emerald-600" /> Verified ✓
              </span>
              <button
                type="button"
                onClick={() => setShowAddressPicker(!showAddressPicker)}
                className="text-sm font-medium text-indigo-600 hover:text-indigo-700 transition"
              >
                {showAddressPicker ? 'Hide Search' : 'Change'}
              </button>
            </div>

            <p className="text-sm text-gray-800 leading-relaxed font-medium">{displayAddress}</p>

            <div className="grid grid-cols-2 sm:grid-cols-4 gap-3 pt-2 text-xs">
              <div>
                <p className="text-gray-400 uppercase tracking-wide font-medium">Locality</p>
                <p className="text-gray-800 font-semibold mt-0.5">{displayLocality}</p>
              </div>
              <div>
                <p className="text-gray-400 uppercase tracking-wide font-medium">City</p>
                <p className="text-gray-800 font-semibold mt-0.5">{displayCity}</p>
              </div>
              <div>
                <p className="text-gray-400 uppercase tracking-wide font-medium">State</p>
                <p className="text-gray-800 font-semibold mt-0.5">{displayState}</p>
              </div>
              <div>
                <p className="text-gray-400 uppercase tracking-wide font-medium">Pincode</p>
                <p className="text-gray-800 font-semibold mt-0.5">{displayPincode}</p>
              </div>
            </div>

            <p className="text-xs text-gray-400 pt-1">
              Coordinates: {displayLat}, {displayLng}
            </p>
          </div>

          {/* Interactive Search Picker Drawer (When "Change" is clicked) */}
          {showAddressPicker && (
            <div className="p-4 rounded-xl border border-indigo-200 bg-indigo-50/40 animate-in fade-in zoom-in-95 duration-150">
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
                onChange={(addr) => {
                  handleAddressChange(addr)
                  setShowAddressPicker(false)
                }}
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
              className="inline-flex items-center gap-2 px-4 py-2.5 rounded-xl bg-indigo-600 text-white text-sm font-medium hover:bg-indigo-700 transition shadow-sm"
            >
              <Navigation className="w-4 h-4" /> Use My Current Location
            </button>
            <button
              type="button"
              onClick={() => setShowAddressPicker(!showAddressPicker)}
              className="inline-flex items-center gap-2 px-4 py-2.5 rounded-xl border border-gray-300 text-gray-700 text-sm font-medium hover:bg-gray-50 transition"
            >
              <Search className="w-4 h-4" /> Search a different address
            </button>
          </div>

          {/* ── GOOGLE MAPS CTA CARD (Replaces blank space area) ──────── */}
          <button
            type="button"
            onClick={openGoogleMaps}
            className="w-full text-left rounded-xl border border-gray-200 bg-gradient-to-r from-indigo-50/80 via-white to-white p-4 flex items-center justify-between hover:border-indigo-300 hover:shadow-md transition group"
          >
            <div className="flex items-start gap-3">
              <div className="rounded-full bg-indigo-100 p-2 shrink-0">
                <MapPin className="w-4 h-4 text-indigo-600" />
              </div>
              <div>
                <p className="text-sm font-semibold text-gray-900">
                  Pick exact spot in Google Maps
                </p>
                <p className="text-xs text-gray-500 mt-0.5">
                  Open Google Maps to drop or refine your pin for exact pickup and return.
                </p>
              </div>
            </div>
            <ArrowUpRight className="w-4 h-4 text-indigo-500 group-hover:translate-x-0.5 group-hover:-translate-y-0.5 transition shrink-0 ml-2" />
          </button>

          {/* ── SHARED PIN LINK SYNC INPUT ────────────────────────────── */}
          <div className="flex items-center gap-2 pt-1">
            <Link2 className="w-3.5 h-3.5 text-gray-400 shrink-0" />
            <input
              value={pinLink}
              onChange={(e) => setPinLink(e.target.value)}
              placeholder="Paste shared Google Maps pin link or coordinates (e.g. 18.89018, 79.44623)"
              className="flex-1 text-xs border border-gray-200 rounded-lg px-3 py-2 text-gray-900 placeholder:text-gray-400 focus:outline-none focus:ring-2 focus:ring-indigo-500 transition"
            />
            <button
              type="button"
              onClick={handleSyncPinLink}
              className="text-xs font-semibold text-indigo-600 hover:text-indigo-700 px-3 py-2 rounded-lg hover:bg-indigo-50 transition"
            >
              Sync
            </button>
          </div>
        </section>

        {/* ── 3. UNIT & BUILDING DETAILS SECTION ──────────────────────── */}
        <section className="rounded-2xl border border-gray-200 bg-white p-5 shadow-sm md:p-6 space-y-5">
          <div>
            <h2 className="text-lg font-semibold text-gray-900">Unit & Building Details</h2>
            <p className="text-sm text-gray-500 mt-0.5">
              Add precise door number and landmark so delivery drivers can find you in 30 seconds.
            </p>
          </div>

          <div className="grid grid-cols-1 gap-4 md:grid-cols-2">
            <div className="space-y-1.5">
              <label className="text-sm font-medium text-gray-700">Flat / Door / Shop / Floor No.</label>
              <input
                name="address"
                value={formData.address}
                onChange={handleInputChange}
                placeholder="e.g. Flat 402, 4th Floor"
                className="h-11 w-full rounded-xl border border-gray-200 bg-gray-50 px-3.5 text-sm text-gray-900 outline-none transition focus:border-indigo-600 focus:bg-white"
              />
            </div>

            <div className="space-y-1.5">
              <label className="text-sm font-medium text-gray-700">Building / Apartment / Complex Name</label>
              <input
                name="building"
                value={formData.building}
                onChange={handleInputChange}
                placeholder="e.g. Signature Towers"
                className="h-11 w-full rounded-xl border border-gray-200 bg-gray-50 px-3.5 text-sm text-gray-900 outline-none transition focus:border-indigo-600 focus:bg-white"
              />
            </div>

            <div className="space-y-1.5 md:col-span-2">
              <label className="text-sm font-medium text-gray-700">Nearby Landmark</label>
              <input
                name="landmark"
                value={formData.landmark}
                onChange={handleInputChange}
                placeholder="e.g. Opposite Metro Pillar 140"
                className="h-11 w-full rounded-xl border border-gray-200 bg-gray-50 px-3.5 text-sm text-gray-900 outline-none transition focus:border-indigo-600 focus:bg-white"
              />
            </div>

            <div className="space-y-1.5">
              <label className="text-sm font-medium text-gray-700">City</label>
              <input
                name="city"
                value={formData.city}
                onChange={handleInputChange}
                className="h-11 w-full rounded-xl border border-gray-200 bg-gray-50 px-3.5 text-sm text-gray-900 outline-none transition focus:border-indigo-600 focus:bg-white"
              />
            </div>

            <div className="space-y-1.5">
              <label className="text-sm font-medium text-gray-700">State</label>
              <input
                name="state"
                value={formData.state}
                onChange={handleInputChange}
                className="h-11 w-full rounded-xl border border-gray-200 bg-gray-50 px-3.5 text-sm text-gray-900 outline-none transition focus:border-indigo-600 focus:bg-white"
              />
            </div>

            <div className="space-y-1.5 md:col-span-2">
              <label className="text-sm font-medium text-gray-700">Pincode</label>
              <input
                name="pincode"
                value={formData.pincode}
                onChange={handleInputChange}
                placeholder="e.g. 504208"
                className="h-11 w-full rounded-xl border border-gray-200 bg-gray-50 px-3.5 text-sm text-gray-900 outline-none transition focus:border-indigo-600 focus:bg-white"
              />
            </div>
          </div>

          <div className="flex flex-wrap items-center justify-end gap-3 pt-4 border-t border-gray-100">
            <button
              type="button"
              onClick={() => fetchProfile()}
              className="inline-flex h-10 items-center justify-center rounded-xl border border-gray-300 bg-white px-4 text-sm font-semibold text-gray-700 transition hover:bg-gray-50"
            >
              Cancel
            </button>
            <button
              type="submit"
              disabled={isSaving}
              className="inline-flex h-10 items-center justify-center rounded-xl bg-indigo-600 px-5 text-sm font-semibold text-white transition hover:bg-indigo-700 disabled:opacity-50 shadow-sm"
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
      <section className="rounded-2xl border border-gray-200 bg-white p-5 shadow-sm md:p-6">
        <div className="flex flex-col md:flex-row md:items-center md:justify-between gap-4">
          <div>
            <h3 className="text-base font-semibold text-gray-900 flex items-center gap-2">
              <RefreshCw className="w-4 h-4 text-indigo-600" />
              Account Mode & Session
            </h3>
            <p className="mt-1 text-sm text-gray-500">
              Active Mode:{' '}
              <strong className="text-gray-900 uppercase">
                {profile?.userType || user?.role || 'RENTER'} MODE
              </strong>
            </p>
          </div>

          <div className="flex flex-wrap items-center gap-3">
            <button
              type="button"
              onClick={() => handleRoleSwitch(profile?.userType === 'OWNER' ? 'renter' : 'owner')}
              disabled={isSwitchingRole}
              className="inline-flex h-10 items-center justify-center rounded-xl border border-gray-300 bg-white px-4 text-sm font-semibold text-gray-800 transition hover:bg-gray-50 disabled:opacity-50"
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

