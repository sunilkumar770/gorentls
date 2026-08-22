'use client'

import { useState, useEffect } from 'react'
import { useAuth } from '@/hooks/useAuth'
import { authService } from '@/services/auth'
import { Typography } from '@/components/ui/Typography'
import { Input } from '@/components/ui/Input'
import { Button } from '@/components/ui/Button'
import { Card } from '@/components/ui/Card'
import { Avatar } from '@/components/ui/Avatar'
import KYCModal from '@/components/profile/KYCModal'
import { toast } from 'react-hot-toast'
import type { Profile } from '@/types'

import { useRouter } from 'next/navigation'
import { Loader2, ShieldCheck, Mail, Phone, Calendar, User, MapPin, CheckCircle2, LogOut } from 'lucide-react'

export default function ProfilePage() {
  const router = useRouter()
  const { user, updateUser, logout, isLoading: authLoading } = useAuth()
  const [profile, setProfile] = useState<Profile | null>(null)
  const [isLoading, setIsLoading] = useState(true)
  const [isSaving, setIsSaving] = useState(false)
  const [isKYCOpen, setIsKYCOpen] = useState(false)

  const [isSwitchingRole, setIsSwitchingRole] = useState(false)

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

  const maxDobDate = (() => {
    const today = new Date();
    today.setFullYear(today.getFullYear() - 18);
    return today.toISOString().split('T')[0];
  })();

  useEffect(() => {
    if (!authLoading && !user) {
      router.push('/login?from=/dashboard/profile')
    }
  }, [authLoading, user, router])

  const [formData, setFormData] = useState({
    fullName: '',
    phone: '',
    address: '',
    city: '',
    state: '',
    pincode: '',
    dateOfBirth: '',
  })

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

  const handleSubmit = async (e: React.FormEvent) => {
    e.preventDefault()
    try {
      setIsSaving(true)
      const data = await authService.updateProfile(formData)
      setProfile(data)
      
      if (user) {
        updateUser(data);
      }
      
      toast.success('Profile updated successfully')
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
        <Loader2 className="h-12 w-12 animate-spin mb-4 text-brand-primary" />
        <p className="text-xl font-medium text-center text-text-secondary">Loading your profile...</p>
      </div>
    )
  }

  if (!user) {
    return null // Redirects via useEffect
  }

  return (
    <div className="max-w-5xl mx-auto space-y-8 animate-in fade-in slide-in-from-bottom-4 duration-500 px-4 md:px-0">
      
      {/* Title Header with dynamic verified badges */}
      <div className="flex flex-col md:flex-row md:items-center justify-between gap-6 bg-surface-lowest dark:bg-surface-subtle p-6 md:p-8 rounded-3xl border border-border-subtle/50 dark:border-slate-800 shadow-[0_4px_25px_rgba(11,28,48,0.03)]">
        <div>
          <Typography variant="h2" className="text-text-primary font-manrope font-black tracking-tight leading-tight">
            Account Settings
          </Typography>
          <Typography variant="body-sm" className="text-text-secondary font-semibold mt-1">
            Manage your credentials, storefront information, and identity trust status
          </Typography>
        </div>
        
        {/* Dynamic Verification Action */}
        <div className="flex items-center gap-3 shrink-0">
          <Badge status={profile?.kycStatus || 'NOT_SUBMITTED'} />
          {profile?.kycStatus !== 'APPROVED' && (
            <Button 
              variant="outline" 
              size="sm" 
              onClick={() => setIsKYCOpen(true)}
              className="rounded-full border-brand-primary/20 text-brand-primary hover:bg-brand-primary/5 dark:text-brand-400 dark:border-brand-400/20 font-bold px-5 active:scale-95"
            >
              {profile?.kycStatus === 'REJECTED' ? 'Retry KYC' : 'Complete KYC'}
            </Button>
          )}
        </div>
      </div>

      <div className="grid grid-cols-1 lg:grid-cols-3 gap-8">
        
        {/* Profile Sidebar */}
        <div className="space-y-6">
          <Card variant="default" className="bg-surface-lowest dark:bg-surface-subtle border border-border-subtle/50 dark:border-slate-800/80 p-6 text-center space-y-5 rounded-3xl shadow-[0_4px_20px_rgba(11,28,48,0.02)]">
            <div className="relative inline-block">
              <Avatar 
                name={profile?.fullName || 'User'} 
                size="xl" 
                src={profile?.profilePicture}
                className="w-28 h-28 text-3xl mx-auto border-4 border-slate-50 dark:border-slate-800 shadow-md rounded-3xl"
              />
              <button className="absolute bottom-1 right-1 p-2 bg-brand-primary text-white rounded-2xl shadow-lg hover:bg-brand-hover active:scale-95 transition-all">
                📷
              </button>
            </div>
            <div>
              <Typography variant="h3" className="text-text-primary font-manrope font-black tracking-tight leading-tight">
                {profile?.fullName}
              </Typography>
              <Typography variant="body-sm" className="text-text-secondary font-semibold mt-1 flex items-center justify-center gap-1.5">
                <Mail className="w-3.5 h-3.5" /> {profile?.email}
              </Typography>
            </div>
            
            <div className="pt-4 border-t border-border-subtle dark:border-border-subtle/30 space-y-3">
              <div className="flex justify-between text-sm py-0.5">
                <span className="font-semibold text-text-secondary">Account Type</span>
                <span className="font-bold text-brand-primary dark:text-brand-400 capitalize">
                  {(profile?.userType || 'RENTER').toLowerCase()}
                </span>
              </div>
              <div className="flex justify-between text-sm py-0.5">
                <span className="font-semibold text-text-secondary">Joined Since</span>
                <span className="font-bold text-text-primary">
                  {profile?.createdAt ? new Date(profile.createdAt).toLocaleDateString('en-US', { month: 'long', year: 'numeric' }) : 'N/A'}
                </span>
              </div>
            </div>
          </Card>

          <Card variant="default" className="bg-surface-lowest dark:bg-surface-subtle border border-border-subtle/50 dark:border-slate-800/80 p-6 space-y-5 rounded-3xl shadow-[0_4px_20px_rgba(11,28,48,0.02)]">
            <Typography variant="h4" className="text-text-primary font-bold tracking-tight">Identity Status</Typography>
            <div className="space-y-4 pt-1">
              <StatusItem label="Email Account Verified" status={true} />
              <StatusItem label="Phone Verified" status={!!profile?.phone} />
              <StatusItem label="Escrow Trust Standard" status={profile?.kycStatus === 'APPROVED'} />
            </div>
          </Card>

          <Card variant="default" className="bg-surface-lowest dark:bg-surface-subtle border border-border-subtle/50 dark:border-slate-800/80 p-6 space-y-5 rounded-3xl shadow-[0_4px_20px_rgba(11,28,48,0.02)]">
            <Typography variant="h4" className="text-text-primary font-bold tracking-tight">Verification & Documents</Typography>
            <div className="space-y-4 pt-1">
              <div className="flex justify-between items-center text-sm py-0.5">
                <span className="font-semibold text-text-secondary">KYC Status</span>
                <span className="font-bold">
                  {profile?.kycStatus === 'APPROVED' && <span className="text-emerald-600 dark:text-emerald-400">VERIFIED ✓</span>}
                  {profile?.kycStatus === 'PENDING' && <span className="text-amber-600 dark:text-amber-400 font-bold">UNDER REVIEW</span>}
                  {profile?.kycStatus === 'REJECTED' && <span className="text-rose-600 dark:text-rose-400">ACTION REQUIRED</span>}
                  {profile?.kycStatus === 'NOT_SUBMITTED' && <span className="text-slate-500">UNVERIFIED</span>}
                </span>
              </div>
              
              {profile?.kycStatus !== 'APPROVED' && (
                <div className="pt-2 border-t border-border-subtle/20 mt-2">
                  <p className="text-xs text-text-tertiary mb-3">
                    {profile?.kycStatus === 'REJECTED' 
                      ? 'Your previous verification failed. Please re-submit valid identity proof.'
                      : 'Please upload identity proof (Aadhaar/PAN/Passport) to secure your account.'}
                  </p>
                  <Button 
                    variant="outline" 
                    size="sm" 
                    onClick={() => setIsKYCOpen(true)}
                    className="w-full rounded-full border-brand-primary/20 text-brand-primary hover:bg-brand-primary/5 dark:text-brand-400 dark:border-brand-400/20 font-bold active:scale-95"
                  >
                    {profile?.kycStatus === 'REJECTED' ? 'Re-submit Documents' : 'Upload Documents'}
                  </Button>
                </div>
              )}
            </div>
          </Card>
        </div>

        {/* Profile Details Edit Form */}
        <div className="lg:col-span-2">
          {/* ✅ FIXED: Pure white background (bg-surface-lowest) in light mode for perfect form elements contrast */}
          <Card variant="default" className="bg-surface-lowest dark:bg-surface-subtle border border-border-subtle/50 dark:border-slate-800/80 p-6 md:p-8 rounded-3xl shadow-[0_4px_20px_rgba(11,28,48,0.02)]">
            <form onSubmit={handleSubmit} className="space-y-6">
              
              <div className="grid grid-cols-1 md:grid-cols-2 gap-6">
                
                <div className="space-y-2">
                  <label className="text-sm font-bold text-text-primary flex items-center gap-1.5">
                    <User className="w-4 h-4 text-brand-primary dark:text-brand-400" /> Full Name
                  </label>
                  <Input 
                    name="fullName"
                    value={formData.fullName}
                    onChange={handleInputChange}
                    placeholder="Enter your full name"
                    required
                    className="bg-surface-lowest dark:bg-surface-raised/30 border-border-subtle focus-visible:ring-brand-primary"
                  />
                </div>
                
                <div className="space-y-2">
                  <label className="text-sm font-bold text-text-primary flex items-center gap-1.5">
                    <Phone className="w-4 h-4 text-brand-primary dark:text-brand-400" /> Phone Number
                  </label>
                  <Input 
                    name="phone"
                    value={formData.phone}
                    onChange={handleInputChange}
                    placeholder="+91 98765 43210"
                    required
                    className="bg-surface-lowest dark:bg-surface-raised/30 border-border-subtle focus-visible:ring-brand-primary"
                  />
                </div>
 
                <div className="space-y-2 md:col-span-2">
                  <label className="text-sm font-bold text-text-primary flex items-center gap-1.5">
                    <MapPin className="w-4 h-4 text-brand-primary dark:text-brand-400" /> Address Details
                  </label>
                  <Input 
                    name="address"
                    value={formData.address}
                    onChange={handleInputChange}
                    placeholder="123 Street Name, Area"
                    className="bg-surface-lowest dark:bg-surface-raised/30 border-border-subtle focus-visible:ring-brand-primary"
                  />
                </div>
 
                <div className="space-y-2">
                  <label className="text-sm font-bold text-text-primary">City</label>
                  <Input 
                    name="city"
                    value={formData.city}
                    onChange={handleInputChange}
                    placeholder="e.g. Mumbai"
                    className="bg-surface-lowest dark:bg-surface-raised/30 border-border-subtle focus-visible:ring-brand-primary"
                  />
                </div>
 
                <div className="space-y-2">
                  <label className="text-sm font-bold text-text-primary">State</label>
                  <Input 
                    name="state"
                    value={formData.state}
                    onChange={handleInputChange}
                    placeholder="e.g. Maharashtra"
                    className="bg-surface-lowest dark:bg-surface-raised/30 border-border-subtle focus-visible:ring-brand-primary"
                  />
                </div>
 
                <div className="space-y-2">
                  <label className="text-sm font-bold text-text-primary">Pincode</label>
                  <Input 
                    name="pincode"
                    value={formData.pincode}
                    onChange={handleInputChange}
                    placeholder="400001"
                    className="bg-surface-lowest dark:bg-surface-raised/30 border-border-subtle focus-visible:ring-brand-primary"
                  />
                </div>
 
                <div className="space-y-2">
                  <label className="text-sm font-bold text-text-primary flex items-center gap-1.5">
                    <Calendar className="w-4 h-4 text-brand-primary dark:text-brand-400" /> Date of Birth
                  </label>
                  <Input 
                    type="date"
                    name="dateOfBirth"
                    max={maxDobDate}
                    value={formData.dateOfBirth}
                    onChange={handleInputChange}
                    className="bg-surface-lowest dark:bg-surface-raised/30 border-border-subtle focus-visible:ring-brand-primary"
                  />
                </div>
              </div>

              {/* Form submit */}
              <div className="pt-6 border-t border-border-subtle dark:border-border-subtle/30 flex justify-end">
                <Button 
                  type="submit" 
                  disabled={isSaving}
                  className="bg-brand-primary hover:bg-brand-hover text-white rounded-full px-10 shadow-md font-semibold h-11 active:scale-95 duration-100"
                >
                  {isSaving ? 'Saving changes...' : 'Save Changes'}
                </Button>
              </div>
            </form>
          </Card>

          <div className="lg:hidden bg-surface-lowest dark:bg-surface-subtle border border-border-subtle/50 dark:border-slate-800/80 p-6 rounded-3xl shadow-[0_4px_20px_rgba(11,28,48,0.02)] mt-8">
            <h3 className="text-sm font-bold text-text-primary mb-3">Session</h3>
            <Button
              variant="danger"
              className="w-full rounded-full"
              onClick={() => {
                logout();
                router.push('/');
              }}
            >
              <LogOut className="h-4 w-4 mr-2" />
              Sign Out
            </Button>
            <p className="text-xs text-text-tertiary mt-2 text-center">
              You will be logged out of all devices.
            </p>
          </div>
        </div>
      </div>

      {/* Account Role & Dashboard Mode Switcher (Exclusively at the Bottom of Profile Page) */}
      <div className="mt-8 bg-surface-lowest dark:bg-surface-subtle border border-border-subtle/50 dark:border-slate-800/80 p-6 md:p-8 rounded-3xl shadow-[0_4px_20px_rgba(11,28,48,0.02)]">
        <div className="flex flex-col md:flex-row items-start md:items-center justify-between gap-6">
          <div className="space-y-1.5 max-w-xl">
            <div className="flex items-center gap-2">
              <span className="text-xl">🔄</span>
              <Typography variant="h4" className="text-text-primary font-bold tracking-tight">
                Account Role & Mode Settings
              </Typography>
            </div>
            <p className="text-xs text-text-secondary leading-relaxed font-medium">
              Switch your active view between <strong className="text-text-primary">Renter Mode</strong> (browse and rent items) and <strong className="text-text-primary">Owner Mode</strong> (manage listings, requests, and payouts).
            </p>
            <div className="inline-flex items-center gap-2 pt-2">
              <span className="text-xs text-text-tertiary font-semibold">Active Mode:</span>
              <span className="text-xs font-extrabold uppercase px-3 py-1 rounded-full bg-brand-selected text-brand-600 border border-brand-selected-border/30">
                {(profile?.userType || user?.role || 'RENTER')} MODE
              </span>
            </div>
          </div>

          <div className="flex flex-col sm:flex-row items-center gap-3 shrink-0 w-full md:w-auto">
            {profile?.userType === 'OWNER' || user?.role === 'OWNER' || user?.role === 'ADMIN' || user?.role === 'SUPER_ADMIN' ? (
              <Button
                onClick={() => handleRoleSwitch(profile?.userType === 'OWNER' ? 'renter' : 'owner')}
                disabled={isSwitchingRole}
                variant={profile?.userType === 'OWNER' ? 'outline' : 'primary'}
                className="w-full md:w-auto rounded-full font-bold px-6 h-11 active:scale-95 shadow-sm"
              >
                {isSwitchingRole ? (
                  <Loader2 className="w-4 h-4 animate-spin mr-2" />
                ) : profile?.userType === 'OWNER' ? (
                  '🛒 Switch to Renter Mode'
                ) : (
                  '🏪 Switch to Owner Mode'
                )}
              </Button>
            ) : (
              <Button
                onClick={() => handleRoleSwitch('owner')}
                disabled={isSwitchingRole}
                variant="primary"
                className="w-full md:w-auto rounded-full font-bold px-6 h-11 active:scale-95 shadow-md"
              >
                {isSwitchingRole ? <Loader2 className="w-4 h-4 animate-spin mr-2" /> : '🚀 Become a Rental Store Owner'}
              </Button>
            )}
          </div>
        </div>
      </div>

      <KYCModal 
        isOpen={isKYCOpen} 
        onClose={() => setIsKYCOpen(false)} 
        onSuccess={fetchProfile}
      />
    </div>
  )
}

function Badge({ status }: { status: string }) {
  const styles: Record<string, string> = {
    APPROVED: 'bg-emerald-100 text-emerald-700 dark:bg-emerald-950/30 dark:text-emerald-400 border border-emerald-200/50',
    PENDING: 'bg-amber-100 text-amber-700 dark:bg-amber-950/30 dark:text-amber-400 border border-amber-200/50',
    REJECTED: 'bg-rose-100 text-rose-700 dark:bg-rose-950/30 dark:text-rose-400 border border-rose-200/50',
    NOT_SUBMITTED: 'bg-slate-100 text-slate-700 dark:bg-slate-900/30 dark:text-slate-400 border border-slate-200/50',
  }

  const labels: Record<string, string> = {
    APPROVED: 'Verified Account',
    PENDING: 'KYC Under Review',
    REJECTED: 'Verification Failed',
    NOT_SUBMITTED: 'Account Unverified',
  }

  return (
    <span className={`inline-flex items-center px-3 py-1 rounded-full text-xs font-bold uppercase tracking-wider ${styles[status] || styles.NOT_SUBMITTED}`}>
      {labels[status] || labels.NOT_SUBMITTED}
    </span>
  )
}

function StatusItem({ label, status }: { label: string; status: boolean }) {
  return (
    <div className="flex items-center justify-between py-2 border-b border-border-subtle/50 dark:border-border-subtle/20 last:border-b-0">
      <span className="text-sm font-semibold text-text-secondary">{label}</span>
      <span className={status ? "text-emerald-500 font-bold" : "text-slate-400 dark:text-slate-500"}>
        {status ? (
          <CheckCircle2 className="w-5 h-5 text-emerald-500 fill-emerald-500/10" />
        ) : (
          <div className="w-5 h-5 rounded-full border-2 border-slate-400 dark:border-slate-500" />
        )}
      </span>
    </div>
  )
}
