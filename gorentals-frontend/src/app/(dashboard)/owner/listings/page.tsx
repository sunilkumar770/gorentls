'use client'

import { useEffect, useState } from 'react'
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
import { CheckCircle2, Circle } from 'lucide-react'

export default function OwnerListingsPage() {
  const { user, loading: authLoading } = useAuth()
  const [listings, setListings] = useState<Listing[]>([])
  const [loading, setLoading] = useState(true)
  const [isBankLinked, setIsBankLinked] = useState(false)

  useEffect(() => {
    if (!authLoading && user) {
      getOwnerListings().then(data => {
        setListings(data)
        setLoading(false)
      })

      supabase
        .from('owner_payout_accounts')
        .select('status')
        .eq('owner_id', user.id)
        .maybeSingle()
        .then(({ data }) => {
          setIsBankLinked(data?.status === 'VERIFIED')
        })
    }
  }, [user, authLoading])

  if (loading || authLoading) return <div className="p-8 text-center text-text-tertiary">Loading listings...</div>

  const isKycApproved = user?.kycStatus === 'APPROVED'
  const actionPath = '/create-listing'
  const actionLabel = 'Create Listing'
  const headerLabel = '+ Add Item'

  // Onboarding steps check
  const kycStatus = user?.kycStatus || 'PENDING'
  const isKycSubmitted = ['PENDING_REVIEW', 'SUBMITTED', 'APPROVED'].includes(kycStatus)

  const steps = [
    { id: 1, label: 'Email Verified', isComplete: !!user?.email, description: 'Confirm your registered email address.' },
    { id: 2, label: 'KYC Submitted', isComplete: isKycSubmitted, description: 'Provide identity details (PAN/Aadhaar).' },
    { id: 3, label: 'KYC Approved', isComplete: isKycApproved, description: 'Administrative verification of submitted documents.' },
    { id: 4, label: 'Bank Account Linked', isComplete: isBankLinked, description: 'Secure RazorpayX payout details verified.' },
    { id: 5, label: 'First Listing Published', isComplete: listings.length > 0, description: 'Publish at least one listing to start earning.' }
  ]

  const completedCount = steps.filter(s => s.isComplete).length

  return (
    <div className="space-y-6">
      <div className="flex items-center justify-between">
        <Typography variant="h2">My Inventory</Typography>
        <Button asChild variant="primary">
          <Link href={actionPath}>{headerLabel}</Link>
        </Button>
      </div>

      {listings.length > 0 && (
        <div className="grid grid-cols-2 sm:grid-cols-4 gap-4 bg-[#0f1115]/50 border border-gray-800 rounded-3xl p-5">
          <div className="space-y-1">
            <p className="text-xs text-gray-400 font-bold uppercase tracking-wider">Total Listings</p>
            <p className="text-2xl font-black text-white">{listings.length}</p>
          </div>
          <div className="space-y-1">
            <p className="text-xs text-emerald-500 font-bold uppercase tracking-wider">Live Listings</p>
            <p className="text-2xl font-black text-emerald-400">{listings.filter(l => l.is_published).length}</p>
          </div>
          <div className="space-y-1">
            <p className="text-xs text-amber-500 font-bold uppercase tracking-wider">Draft Listings</p>
            <p className="text-2xl font-black text-amber-400">{listings.filter(l => !l.is_published).length}</p>
          </div>
          <div className="space-y-1">
            <p className="text-xs text-indigo-400 font-bold uppercase tracking-wider">KYC Onboarding</p>
            <p className={`text-sm font-black ${isKycApproved ? 'text-emerald-400' : 'text-amber-400'}`}>
              {kycStatus.replace('_', ' ')}
            </p>
          </div>
        </div>
      )}

      {listings.length === 0 ? (
        <div className="space-y-6">
          <EmptyState
            icon="🏷️"
            title="No active listings"
            description="You haven't listed any items yet."
            action={<Button asChild variant="secondary"><Link href={actionPath}>{actionLabel}</Link></Button>}
          />

          <div className="bg-[#0f1115]/50 dark:bg-slate-900/30 border border-gray-800 rounded-3xl p-6 shadow-sm space-y-4">
            <div className="flex flex-col sm:flex-row items-start sm:items-center justify-between gap-4 border-b border-gray-800 pb-3">
              <div>
                <Typography variant="h4" className="text-white font-bold">
                  Onboarding Checklist
                </Typography>
                <p className="text-xs text-gray-400 mt-0.5">
                  Complete these steps to unlock active listing permissions and payouts.
                </p>
              </div>
              <div className="px-3 py-1 bg-gray-900 border border-gray-800 rounded-full text-xs font-bold text-white font-mono shrink-0">
                {completedCount}/5 Steps Done
              </div>
            </div>

            <div className="grid grid-cols-1 md:grid-cols-5 gap-3.5">
              {steps.map((step) => (
                <div 
                  key={step.id} 
                  className={`p-3.5 rounded-xl border transition ${
                    step.isComplete 
                      ? 'bg-emerald-950/5 border-emerald-900/25' 
                      : 'bg-gray-900/40 border-gray-800'
                  }`}
                >
                  <div className="flex items-center gap-1.5 mb-1.5">
                    {step.isComplete ? (
                      <CheckCircle2 className="h-4 w-4 text-emerald-500 shrink-0" />
                    ) : (
                      <Circle className="h-4 w-4 text-gray-600 shrink-0" />
                    )}
                    <span className={`text-xs font-bold ${step.isComplete ? 'text-emerald-400' : 'text-gray-300'}`}>
                      {step.label}
                    </span>
                  </div>
                  <p className="text-[10px] text-gray-500 leading-normal">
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
                  <img src={item.listing_images[0].image_url} alt={item.title} className="w-full h-full object-cover group-hover:scale-105 transition-transform duration-500" />
                ) : (
                  <div className="flex items-center justify-center h-full text-text-tertiary text-4xl">📷</div>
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
                  <Typography variant="body-md" className="font-extrabold text-brand-600">
                    ₹{item.price_per_day?.toLocaleString('en-IN')}/day
                  </Typography>
                  <Link
                    href={`/owner/listings/${item.id}/edit`}
                    className="text-xs font-bold text-brand-600 hover:text-brand-800 transition-colors px-3 py-1.5 bg-brand-50 rounded-lg hover:bg-brand-100"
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
