'use client'

import { useEffect, useState } from 'react'
import { useAuth } from '@/hooks/useAuth'
import { supabase } from '@/lib/supabase'
import { getOwnerListings, publishListing, deleteListing, invalidateListingCache } from '@/services/listings'
import { invalidateSwrCache } from '@/lib/swrCache'
import { resolveImageUrl } from '@/lib/utils'
import { Card } from '@/components/ui/Card'
import { Typography } from '@/components/ui/Typography'
import { Button } from '@/components/ui/Button'
import { Badge } from '@/components/ui/Badge'
import { EmptyState } from '@/components/ui/EmptyState'
import { ConfirmDialog } from '@/components/ui/ConfirmDialog'
import { Loader2, Rocket, Trash2, AlertCircle, FileText, Car, ShieldCheck, Clock } from 'lucide-react'
import { toast } from 'react-hot-toast'
import Link from 'next/link'
import { useRouter } from 'next/navigation'
import Image from 'next/image'

export default function OwnerDraftsPage() {
  const router = useRouter()
  const { user } = useAuth()
  const [drafts, setDrafts] = useState<any[]>([])
  const [isLoading, setIsLoading] = useState(true)
  const [isPublishing, setIsPublishing] = useState<string | null>(null)
  const [isSubmittingId, setIsSubmittingId] = useState<string | null>(null)
  const [deleteTarget, setDeleteTarget] = useState<{ id: string; title: string } | null>(null)
  const [isDeleting, setIsDeleting] = useState(false)

  const fetchDrafts = async () => {
    try {
      setIsLoading(true)
      const allListings = await getOwnerListings()
      const filteredDrafts = (allListings || []).filter((item) => {
        const rawStatus = (item.status || '').toLowerCase()
        return !item.is_published && rawStatus !== 'deleted' && rawStatus !== 'archived'
      })
      setDrafts(filteredDrafts)
    } catch (err) {
      console.error('Failed to fetch drafts:', err)
      toast.error('Failed to load draft listings')
    } finally {
      setIsLoading(false)
    }
  }

  useEffect(() => {
    if (user) fetchDrafts()
  }, [user])

  const handlePublish = async (id: string) => {
    if (user?.kycStatus !== 'APPROVED') {
      toast.error('Complete KYC to publish listings')
      return
    }

    try {
      setIsPublishing(id)
      await publishListing(id)
      invalidateSwrCache('owner-listings:')
      invalidateListingCache(id)
      toast.success('Listing published successfully!')
      setDrafts(prev => prev.filter(d => d.id !== id))
    } catch (err: any) {
      const msg = err.message || 'Failed to publish listing'
      toast.error(msg)
    } finally {
      setIsPublishing(null)
    }
  }

  const handleSubmitForVerification = async (id: string) => {
    try {
      setIsSubmittingId(id)
      const res = await fetch(`/api/owner/listings/${id}`, {
        method: 'PATCH',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ submitForVerification: true }),
      })
      const data = await res.json().catch(() => ({}))
      if (!res.ok || !data.success) {
        toast.error(data.message || 'Please complete vehicle details before submitting for verification.')
        router.push(`/owner/listings/${id}/edit`)
        return
      }
      toast.success(data.message || 'Submitted for verification!')
      invalidateSwrCache('owner-listings:')
      invalidateListingCache(id)
      setDrafts((prev) => prev.map((d) => (d.id === id ? { ...d, verification_status: 'PENDING' } : d)))
    } catch (err: any) {
      toast.error(err?.message || 'Failed to submit for verification')
    } finally {
      setIsSubmittingId(null)
    }
  }

  const handleConfirmDelete = async () => {
    if (!deleteTarget) return
    try {
      setIsDeleting(true)
      await deleteListing(deleteTarget.id)
      invalidateSwrCache('owner-listings:')
      invalidateListingCache(deleteTarget.id)
      toast.success('Draft deleted')
      setDrafts(prev => prev.filter(d => d.id !== deleteTarget.id))
      setDeleteTarget(null)
    } catch {
      toast.error('Failed to delete draft')
    } finally {
      setIsDeleting(false)
    }
  }

  if (isLoading) {
    return (
      <div className="py-24 flex flex-col items-center justify-center gap-4 text-slate-400">
        <Loader2 className="w-8 h-8 animate-spin text-indigo-500" />
        <p className="text-sm font-medium">Fetching your drafts...</p>
      </div>
    )
  }

  const isKycApproved = user?.kycStatus === 'APPROVED'

  return (
    <div className="space-y-8 animate-in fade-in slide-in-from-bottom-4 duration-700">
      <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-4">
        <div>
          <h1 className="text-3xl font-bold text-slate-900 dark:text-white tracking-tight font-display">
            Draft Listings
          </h1>
          <p className="text-slate-500 dark:text-slate-400 mt-1 font-medium">
            Manage your unpublished assets
          </p>
        </div>
        <Button asChild variant="secondary">
          <Link href="/owner">Back to Dashboard</Link>
        </Button>
      </div>

      {!isKycApproved && drafts.length > 0 && (
        <Card className="bg-status-warn-bg dark:bg-status-warning-bg/15 border-2 border-status-warning-border dark:border-status-warning-border/20 p-5 rounded-2xl animate-in fade-in">
          <div className="flex gap-3.5 items-start">
            <AlertCircle className="w-5 h-5 text-amber-800 dark:text-amber-400 shrink-0 mt-0.5" />
            <p className="text-sm font-medium text-slate-800 dark:text-slate-200 leading-relaxed">
              You cannot publish these drafts until your KYC is approved. 
              <Link href="/dashboard/kyc" className="ml-2 text-brand-primary dark:text-brand-400 hover:underline font-bold inline-flex items-center gap-0.5">
                Complete KYC now &rarr;
              </Link>
            </p>
          </div>
        </Card>
      )}

      {drafts.length === 0 ? (
        <div className="bg-surface-lowest dark:bg-surface-subtle rounded-3xl border border-dashed border-border-subtle p-12">
          <EmptyState
            icon={<FileText className="w-12 h-12 text-text-muted opacity-40 mx-auto" />}
            title="No drafts found"
            description="All your listings are either published or you haven't created any yet."
            cta={{ label: 'Create Listing', href: '/create-listing' }}
          />
        </div>
      ) : (
        <div className="grid grid-cols-1 md:grid-cols-2 gap-6">
          {drafts.map((draft) => {
            const thumbUrl =
              draft.listing_images?.[0]?.image_url ||
              (draft.images?.[0] ? resolveImageUrl(draft.images[0]) : '');
            return (
            <Card key={draft.id} variant="bordered" className="overflow-hidden flex flex-col group">
              <div className="aspect-[16/9] relative overflow-hidden bg-surface-raised">
                {thumbUrl ? (
                  <Image 
                    src={thumbUrl} 
                    alt={draft.title} 
                    fill
                    sizes="(max-width: 768px) 100vw, 50vw"
                    className="object-cover transition-transform group-hover:scale-105" 
                  />
                ) : (
                  <div className="flex items-center justify-center h-full text-text-muted">
                    <Car className="w-10 h-10 opacity-30" />
                  </div>
                )}
                <div className="absolute top-3 right-3">
                  {draft.verification_status === 'VERIFIED' ? (
                    <Badge variant="success" size="sm">VERIFIED — READY</Badge>
                  ) : draft.verification_status === 'PENDING' ? (
                    <Badge variant="warning" size="sm">IN VERIFICATION</Badge>
                  ) : draft.verification_status === 'REJECTED' ? (
                    <Badge variant="error" size="sm">ACTION REQUIRED</Badge>
                  ) : (
                    <Badge variant="warning" size="sm">DRAFT</Badge>
                  )}
                </div>
              </div>
              
              <div className="p-5 flex-1 flex flex-col">
                <div className="flex-1">
                  <Typography variant="body-md" className="font-bold text-text-primary truncate">
                    {draft.title}
                  </Typography>
                  <Typography variant="body-xs" className="mt-1 line-clamp-2 text-text-secondary">
                    {draft.description}
                  </Typography>
                </div>

                <div className="mt-6 pt-4 border-t border-border-subtle flex items-center justify-between gap-4">
                  <div className="flex items-center gap-2">
                    {draft.verification_status === 'VERIFIED' ? (
                      <Button
                        variant="primary"
                        size="sm"
                        disabled={!isKycApproved || isPublishing === draft.id}
                        onClick={() => handlePublish(draft.id)}
                        className="flex-1 sm:flex-none min-h-[44px]"
                      >
                        {isPublishing === draft.id ? (
                          <Loader2 className="w-4 h-4 animate-spin" />
                        ) : (
                          <Rocket className="w-4 h-4" />
                        )}
                        <span>Publish</span>
                      </Button>
                    ) : draft.verification_status === 'PENDING' ? (
                      <Button
                        variant="secondary"
                        size="sm"
                        disabled
                        className="flex-1 sm:flex-none min-h-[44px] opacity-80"
                      >
                        <Clock className="w-4 h-4" />
                        <span>Awaiting Review</span>
                      </Button>
                    ) : draft.verification_status === 'REJECTED' ? (
                      <Button asChild variant="primary" size="sm" className="flex-1 sm:flex-none min-h-[44px]">
                        <Link href={`/owner/listings/${draft.id}/edit`}>
                          <ShieldCheck className="w-4 h-4" />
                          <span>Fix &amp; Resubmit</span>
                        </Link>
                      </Button>
                    ) : (
                      <Button
                        variant="primary"
                        size="sm"
                        disabled={isSubmittingId === draft.id}
                        onClick={() => handleSubmitForVerification(draft.id)}
                        className="flex-1 sm:flex-none min-h-[44px]"
                      >
                        {isSubmittingId === draft.id ? (
                          <Loader2 className="w-4 h-4 animate-spin" />
                        ) : (
                          <ShieldCheck className="w-4 h-4" />
                        )}
                        <span>Submit for Verification</span>
                      </Button>
                    )}
                    <Button asChild variant="secondary" size="sm" className="min-h-[44px]">
                      <Link href={`/owner/listings/${draft.id}/edit`}>Edit</Link>
                    </Button>
                  </div>
                  <button
                    type="button"
                    onClick={() => setDeleteTarget({ id: draft.id, title: draft.title || 'this draft' })}
                    className="p-2 text-text-muted hover:text-status-danger-text transition-colors min-h-[44px] min-w-[44px] flex items-center justify-center rounded-xl focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-status-error-border"
                    title="Delete draft"
                    aria-label={`Delete ${draft.title}`}
                  >
                    <Trash2 size={18} />
                  </button>
                </div>
              </div>
            </Card>
            );
          })}
        </div>
      )}

      <ConfirmDialog
        open={Boolean(deleteTarget)}
        onOpenChange={(open) => {
          if (!open) setDeleteTarget(null)
        }}
        title="Delete Draft Listing?"
        description={`Are you sure you want to permanently delete "${deleteTarget?.title || 'this draft'}"? This action cannot be undone.`}
        confirmLabel="Delete Draft"
        variant="destructive"
        loading={isDeleting}
        onConfirm={handleConfirmDelete}
      />
    </div>
  )
}
