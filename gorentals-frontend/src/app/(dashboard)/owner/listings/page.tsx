'use client'

import { useEffect, useState, useMemo } from 'react'
import Image from 'next/image'
import { useAuth } from '@/hooks/useAuth'
import { getOwnerListings } from '@/services/listings'
import type { Listing } from '@/types'
import Link from 'next/link'
import { Typography } from '@/components/ui/Typography'
import { Button } from '@/components/ui/Button'
import { Card } from '@/components/ui/Card'
import { Badge } from '@/components/ui/Badge'
import { EmptyState } from '@/components/ui/EmptyState'

import { supabase } from '@/lib/supabase'
import { CheckCircle2, Circle, Camera, Package, RefreshCw, AlertCircle } from 'lucide-react'

export default function OwnerListingsPage() {
  const { user, loading: authLoading } = useAuth()
  const [listings, setListings] = useState<Listing[]>([])
  const [loading, setLoading] = useState(true)
  const [error, setError] = useState<string | null>(null)
  const [isBankLinked, setIsBankLinked] = useState(false)

  const fetchListings = () => {
    if (!user) return
    setLoading(true)
    setError(null)
    getOwnerListings()
      .then(data => {
        setListings(data || [])
        setLoading(false)
      })
      .catch(err => {
        console.error('Failed to load listings:', err)
        setError(err?.message || 'Failed to load inventory listings')
        setLoading(false)
      })

    Promise.resolve(
      supabase
        .from('owner_payout_accounts')
        .select('status')
        .eq('owner_id', user.id)
        .maybeSingle()
    )
      .then((res: any) => {
        setIsBankLinked(res?.data?.status === 'VERIFIED')
      })
      .catch((err: any) => {
        console.warn('Bank link check skipped:', err)
      })
  }

  useEffect(() => {
    if (!authLoading && user) {
      fetchListings()
    }
  }, [user, authLoading])

  const isKycApproved = user?.kycStatus === 'APPROVED'
  const actionPath = '/create-listing'
  const actionLabel = 'Create Listing'
  const headerLabel = '+ Add Item'

  // Onboarding steps check
  const kycStatus = user?.kycStatus || 'PENDING'
  const isKycSubmitted = ['PENDING_REVIEW', 'SUBMITTED', 'APPROVED'].includes(kycStatus)

  const steps = useMemo(() => [
    { id: 1, label: 'Email Verified', isComplete: !!user?.email, description: 'Confirm your registered email address.' },
    { id: 2, label: 'KYC Submitted', isComplete: isKycSubmitted, description: 'Provide identity details (PAN/Aadhaar).' },
    { id: 3, label: 'KYC Approved', isComplete: isKycApproved, description: 'Administrative verification of submitted documents.' },
    { id: 4, label: 'Bank Account Linked', isComplete: isBankLinked, description: 'Secure RazorpayX payout details verified.' },
    { id: 5, label: 'First Listing Published', isComplete: listings.length > 0, description: 'Publish at least one listing to start earning.' }
  ], [user?.email, isKycSubmitted, isKycApproved, isBankLinked, listings.length])

  const completedCount = steps.filter(s => s.isComplete).length

  if (loading || authLoading) {
    return (
      <div className="space-y-6 animate-pulse">
        <div className="h-10 w-48 bg-surface-lowest dark:bg-surface-subtle rounded-xl" />
        <div className="grid grid-cols-1 sm:grid-cols-4 gap-4 h-24 bg-surface-lowest dark:bg-surface-subtle rounded-3xl" />
        <div className="grid grid-cols-1 md:grid-cols-3 gap-6">
          {[1, 2, 3].map(i => (
            <div key={i} className="h-64 bg-surface-lowest dark:bg-surface-subtle rounded-2xl" />
          ))}
        </div>
      </div>
    )
  }

  if (error) {
    return (
      <div className="p-8 bg-status-danger-bg rounded-3xl border border-status-error-border/20 text-center space-y-4 max-w-md mx-auto my-12">
        <AlertCircle className="w-10 h-10 text-status-danger-text mx-auto" />
        <div className="space-y-1">
          <h3 className="font-bold text-text-primary text-base">Unable to Load Inventory</h3>
          <p className="text-xs text-text-secondary">{error}</p>
        </div>
        <Button variant="outline" size="sm" onClick={fetchListings} className="gap-1.5 min-h-[44px]">
          <RefreshCw className="w-4 h-4" /> Retry
        </Button>
      </div>
    )
  }

  return (
    <div className="space-y-6">
      <div className="flex items-center justify-between">
        <Typography variant="h1" className="text-2xl sm:text-3xl font-black text-text-primary">My Inventory</Typography>
        <Button asChild variant="primary" className="min-h-[44px]">
          <Link href={actionPath}>{headerLabel}</Link>
        </Button>
      </div>

      {listings.length > 0 && (
        <div className="grid grid-cols-2 sm:grid-cols-4 border border-border-subtle bg-surface-lowest dark:bg-surface-subtle rounded-3xl p-5 divide-y sm:divide-y-0 sm:divide-x divide-border-subtle text-text-primary gap-4 sm:gap-0">
          <div className="space-y-1 pr-2">
            <p className="text-xs font-bold uppercase tracking-wider text-text-muted">Total Listings</p>
            <p className="text-2xl font-black">{listings.length}</p>
          </div>
          <div className="space-y-1 pl-0 sm:pl-4 pr-2 pt-3 sm:pt-0">
            <p className="text-xs font-bold uppercase tracking-wider text-text-muted">Live Listings</p>
            <p className="text-2xl font-black text-emerald-600 dark:text-emerald-400">{listings.filter(l => l.is_published).length}</p>
          </div>
          <div className="space-y-1 pl-0 sm:pl-4 pr-2 pt-3 sm:pt-0">
            <p className="text-xs font-bold uppercase tracking-wider text-text-muted">Draft Listings</p>
            <p className="text-2xl font-black text-amber-600 dark:text-amber-400">{listings.filter(l => !l.is_published).length}</p>
          </div>
          <div className="space-y-1 pl-0 sm:pl-4 pt-3 sm:pt-0">
            <p className="text-xs font-bold uppercase tracking-wider text-text-muted">KYC Onboarding</p>
            <p className="text-sm font-black uppercase text-text-primary">
              {kycStatus.replace('_', ' ')}
            </p>
          </div>
        </div>
      )}

      {listings.length === 0 ? (
        <div className="space-y-6">
          <EmptyState
            icon={<Package className="w-12 h-12 text-text-muted opacity-40 mx-auto" />}
            title="No active listings"
            description="You haven't listed any items yet."
            action={<Button asChild variant="secondary" className="min-h-[44px]"><Link href={actionPath}>{actionLabel}</Link></Button>}
          />

          <div className="bg-surface-lowest dark:bg-surface-subtle border border-border-subtle rounded-3xl p-6 shadow-sm space-y-4">
            <div className="flex flex-col sm:flex-row items-start sm:items-center justify-between gap-4 border-b border-border-subtle/50 pb-3">
              <div>
                <Typography variant="h4" className="text-text-primary font-bold">
                  Onboarding Checklist
                </Typography>
                <p className="text-xs text-text-secondary mt-0.5">
                  Complete these steps to unlock active listing permissions and payouts.
                </p>
              </div>
              <div className="px-3 py-1 bg-surface-base dark:bg-slate-800 border border-border-subtle rounded-full text-xs font-bold text-text-primary font-mono shrink-0">
                {completedCount}/5 Steps Done
              </div>
            </div>

            <div className="grid grid-cols-1 md:grid-cols-5 gap-3.5">
              {steps.map((step) => (
                <div 
                  key={step.id} 
                  className={`p-3.5 rounded-xl border transition ${
                    step.isComplete 
                      ? 'bg-emerald-950/5 border-emerald-900/25 dark:bg-emerald-950/20' 
                      : 'bg-surface-base/60 border-border-subtle dark:bg-slate-800/40'
                  }`}
                >
                  <div className="flex items-center gap-1.5 mb-1.5">
                    {step.isComplete ? (
                      <CheckCircle2 className="h-4 w-4 text-emerald-500 shrink-0" />
                    ) : (
                      <Circle className="h-4 w-4 text-text-muted shrink-0" />
                    )}
                    <span className={`text-xs font-bold ${step.isComplete ? 'text-emerald-500 dark:text-emerald-400' : 'text-text-secondary'}`}>
                      {step.label}
                    </span>
                  </div>
                  <p className="text-xs text-text-muted leading-normal">
                    {step.description}
                  </p>
                </div>
              ))}
            </div>
          </div>
        </div>
      ) : (
        <div className="grid grid-cols-1 md:grid-cols-2 lg:grid-cols-3 gap-6">
          {listings.map(item => (
            <Card key={item.id} padding="none" interactive className="overflow-hidden group">
              <div className="aspect-[4/3] bg-surface-raised relative overflow-hidden">
                {item.listing_images?.[0] ? (
                  <Image 
                    src={item.listing_images[0].image_url} 
                    alt={item.title} 
                    fill 
                    sizes="(max-width: 768px) 100vw, 33vw"
                    className="object-cover group-hover:scale-105 transition-transform duration-500" 
                  />
                ) : (
                  <div className="flex items-center justify-center h-full text-text-muted">
                    <Camera className="w-10 h-10 opacity-30" />
                  </div>
                )}
                <div className="absolute top-3 right-3 flex gap-2">
                  <Badge variant={item.is_published ? 'success' : 'warning'} size="sm">
                    {item.is_published ? 'Published' : 'Draft'}
                  </Badge>
                </div>
              </div>
              <div className="p-4 flex flex-col h-[140px]">
                <Typography variant="body-sm" className="font-bold text-text-primary truncate">{item.title}</Typography>
                <Typography variant="body-xs" className="text-text-secondary mt-1 line-clamp-2 min-h-[40px]">{item.description || 'No description provided.'}</Typography>
                <div className="mt-auto flex items-center justify-between">
                  <Typography variant="body-md" className="font-extrabold text-brand-primary">
                    ₹{item.price_per_day?.toLocaleString('en-IN')}/day
                  </Typography>
                  <Link
                    href={`/owner/listings/${item.id}/edit`}
                    aria-label={`Edit ${item.title}`}
                    className="min-h-[44px] px-4 py-2 flex items-center justify-center text-xs font-bold text-brand-primary hover:text-brand-hover transition-colors bg-brand-50 dark:bg-brand-950/30 rounded-xl hover:bg-brand-100 dark:hover:bg-brand-900/40 focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-brand-500"
                  >
                    EDIT
                  </Link>
                </div>
              </div>
            </Card>
          ))}
        </div>
      )}
    </div>
  )
}
