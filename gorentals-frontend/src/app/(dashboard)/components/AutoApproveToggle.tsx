// src/app/(dashboard)/components/AutoApproveToggle.tsx
'use client'

import { useState, useEffect, useTransition } from 'react'
import { Card } from '@/components/ui/Card'
import { Typography } from '@/components/ui/Typography'
import { toast } from 'react-hot-toast'
import { Sparkles, Shield, Clock, Loader2, Lock, AlertTriangle } from 'lucide-react'
import { updateAutoApproveAction } from '@/app/actions/settings'
import Link from 'next/link'
import { Button } from '@/components/ui/Button'
import type { KycLifecycleState } from '@/constants/kyc-dashboard'

interface AutoApproveToggleProps {
  initialState: boolean
  userId: string
  isVerified?: boolean
  kycState?: KycLifecycleState
}

export function AutoApproveToggle({
  initialState,
  isVerified = true,
  kycState = isVerified ? 'approved' : 'not_started',
}: AutoApproveToggleProps) {
  const [enabled, setEnabled] = useState<boolean>(initialState)
  const [isPending, startTransition] = useTransition()

  useEffect(() => {
    setEnabled(initialState)
  }, [initialState])

  const handleToggleStateMutation = async () => {
    if (isPending) return

    if (!isVerified) {
      if (kycState === 'submitted') {
        toast('Available after your KYC is approved. Review in progress.', {
          icon: '⏳',
        })
      } else if (kycState === 'changes_requested') {
        toast.error('Available after your updated KYC is approved. Revisions requested.')
      } else {
        toast.error('Complete store verification (KYC) to unlock Instant Booking Approval.')
      }
      return
    }

    const targetState = !enabled

    // Optimistic UI state switch
    setEnabled(targetState)

    startTransition(async () => {
      try {
        const res = await updateAutoApproveAction(targetState)
        if (res.error) {
          throw new Error(res.message || res.error)
        }

        toast.success(
          targetState
            ? 'Instant Booking Enabled. All incoming requests will be approved instantly.'
            : 'Manual Booking Enabled. You will review all requests manually.'
        )
      } catch (err: any) {
        console.error('[AutoApproveToggle] Reversal rollback:', err.message || err)
        // Rollback state
        setEnabled(!targetState)
        toast.error(err.message || 'Failed to update instant booking preference. Retry available.')
      }
    })
  }

  // Resolve state-specific description
  const getDescription = () => {
    if (isVerified || kycState === 'approved') {
      return 'Automate your rental pipeline. Let renters book instantly when your vehicle is available, or manually verify each inquiry to match your schedule.'
    }
    if (kycState === 'submitted') {
      return 'Available after your KYC is approved. Review in progress.'
    }
    if (kycState === 'changes_requested') {
      return 'Available after your updated KYC is approved. Revisions requested.'
    }
    if (kycState === 'draft') {
      return 'Available after your KYC is approved. Complete your saved draft.'
    }
    return 'Complete store verification to activate instant booking.'
  }

  return (
    <Card className="overflow-hidden border-none shadow-xl bg-gradient-to-br from-slate-900 via-indigo-950 to-slate-900 text-white relative p-6 md:p-8">
      {/* Decorative backdrop gradients */}
      <div className="absolute top-0 right-0 w-80 h-80 bg-indigo-500/10 rounded-full blur-3xl -mr-32 -mt-32 pointer-events-none" />
      <div className="absolute bottom-0 left-0 w-64 h-64 bg-violet-600/10 rounded-full blur-2xl -ml-20 -mb-20 pointer-events-none" />

      <div className="relative z-10 flex flex-col md:flex-row md:items-center justify-between gap-6">
        <div className="space-y-3 max-w-xl">
          <div className="flex items-center gap-2">
            <span className="flex items-center justify-center w-8 h-8 rounded-lg bg-indigo-500/20 text-indigo-400">
              <Sparkles className="w-4 h-4 animate-pulse text-indigo-400" />
            </span>
            <span className="text-xs font-bold uppercase tracking-widest text-indigo-400">
              Preference Settings
            </span>
          </div>

          <div className="flex items-center gap-2.5">
            <Typography variant="h3" className="text-white font-extrabold tracking-tight animate-in slide-in-from-left duration-500">
              Instant booking
            </Typography>
            {!isVerified && (
              <span className="inline-flex items-center gap-1 px-2.5 py-0.5 rounded-full text-[11px] font-bold bg-amber-500/20 text-amber-300 border border-amber-500/30">
                <Lock className="w-3 h-3" aria-hidden="true" /> Locked
              </span>
            )}
          </div>

          <Typography variant="body-sm" className="text-slate-300 leading-relaxed font-medium">
            {getDescription()}
          </Typography>

          {!isVerified && (
            <div className="pt-2">
              {kycState === 'submitted' ? (
                <Button asChild variant="primary" size="sm" className="rounded-full bg-indigo-600 hover:bg-indigo-500 text-white min-h-[44px]">
                  <Link href="/dashboard/kyc/review">
                    <Clock className="w-4 h-4 mr-2" /> View submission
                  </Link>
                </Button>
              ) : kycState === 'changes_requested' ? (
                <Button asChild variant="primary" size="sm" className="rounded-full bg-amber-600 hover:bg-amber-500 text-white min-h-[44px]">
                  <Link href="/dashboard/kyc">
                    <AlertTriangle className="w-4 h-4 mr-2" /> Fix and resubmit
                  </Link>
                </Button>
              ) : (
                <Button asChild variant="primary" size="sm" className="rounded-full bg-indigo-600 hover:bg-indigo-500 text-white min-h-[44px]">
                  <Link href="/dashboard/kyc">
                    <Shield className="w-4 h-4 mr-2" /> Complete verification
                  </Link>
                </Button>
              )}
            </div>
          )}
        </div>

        {/* The Premium Toggle Switch */}
        <div className="flex flex-col items-center sm:items-end justify-center shrink-0">
          <button
            type="button"
            role="switch"
            aria-checked={enabled}
            aria-disabled={!isVerified}
            onClick={handleToggleStateMutation}
            disabled={isPending || !isVerified}
            className={`w-20 h-11 rounded-full p-1 transition-all duration-500 focus-visible:outline-none focus-visible:ring-4 focus-visible:ring-indigo-500/40 ${
              enabled ? 'bg-gradient-to-r from-emerald-500 to-teal-500' : 'bg-slate-700'
            } relative shadow-lg ${isPending || !isVerified ? 'opacity-50 cursor-not-allowed' : 'cursor-pointer'}`}
            aria-label="Instant booking toggle"
          >
            <div
              className={`w-9 h-9 rounded-full bg-white shadow-md transform transition-transform duration-500 flex items-center justify-center ${
                enabled ? 'translate-x-9' : 'translate-x-0'
              }`}
            >
              {isPending ? (
                <Loader2 className="w-4 h-4 text-indigo-600 animate-spin" />
              ) : !isVerified ? (
                <Lock className="w-3.5 h-3.5 text-slate-500" />
              ) : (
                <span className={`w-2.5 h-2.5 rounded-full ${enabled ? 'bg-emerald-500' : 'bg-slate-400'}`} />
              )}
            </div>
          </button>
          
          <div className="mt-3 flex gap-2">
            <span className={`text-xs px-2.5 py-0.5 rounded-full font-extrabold uppercase tracking-wider border transition-all duration-350 ${
              !enabled 
                ? 'bg-indigo-500/20 text-indigo-300 border-indigo-500/40' 
                : 'bg-slate-800/50 text-slate-500 border-slate-700/30'
            }`}>
              Manual Review
            </span>
            <span className={`text-xs px-2.5 py-0.5 rounded-full font-extrabold uppercase tracking-wider border transition-all duration-350 ${
              enabled 
                ? 'bg-emerald-500/20 text-emerald-300 border-emerald-500/40' 
                : 'bg-slate-800/50 text-slate-500 border-slate-700/30'
            }`}>
              Instant Auto
            </span>
          </div>
        </div>
      </div>

      {/* Feature cards for explanation */}
      <div className="grid grid-cols-1 md:grid-cols-2 gap-4 mt-8 relative z-10 pt-6 border-t border-white/10">
        <button
          type="button"
          onClick={() => !enabled && handleToggleStateMutation()}
          disabled={isPending || !isVerified}
          className={`flex gap-4 p-4 rounded-xl text-left transition-all duration-300 ${
            enabled 
              ? 'bg-white/5 border border-emerald-500/30 shadow-md shadow-emerald-500/5 scale-[1.02]' 
              : 'hover:bg-white/5 border border-transparent'
          } ${!isVerified ? 'cursor-not-allowed opacity-75' : 'cursor-pointer'} focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-emerald-400`}
        >
          <div className={`w-10 h-10 rounded-xl flex items-center justify-center shrink-0 ${
            enabled ? 'bg-emerald-500/20 text-emerald-400' : 'bg-slate-800 text-slate-400'
          }`}>
            <Clock className="w-5 h-5" />
          </div>
          <div>
            <Typography variant="body-sm" className="font-bold text-white">
              Instant Confirmations (Auto)
            </Typography>
            <Typography variant="body-xs" className="mt-1 text-slate-400 leading-normal">
              Bookings are approved immediately. Blocked dates are generated instantly to maximize occupancy and revenue.
            </Typography>
          </div>
        </button>

        <button
          type="button"
          onClick={() => enabled && handleToggleStateMutation()}
          disabled={isPending || !isVerified}
          className={`flex gap-4 p-4 rounded-xl text-left transition-all duration-300 ${
            !enabled 
              ? 'bg-white/5 border border-indigo-500/30 shadow-md shadow-indigo-500/5 scale-[1.02]' 
              : 'hover:bg-white/5 border border-transparent'
          } ${!isVerified ? 'cursor-not-allowed opacity-75' : 'cursor-pointer'} focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-indigo-400`}
        >
          <div className={`w-10 h-10 rounded-xl flex items-center justify-center shrink-0 ${
            !enabled ? 'bg-indigo-500/20 text-indigo-400' : 'bg-slate-800 text-slate-400'
          }`}>
            <Shield className="w-5 h-5" />
          </div>
          <div>
            <Typography variant="body-sm" className="font-bold text-white">
              Manual Verification
            </Typography>
            <Typography variant="body-xs" className="mt-1 text-slate-400 leading-normal">
              You retain 100% control. Every booking request must be manually accepted or declined via your requests panel.
            </Typography>
          </div>
        </button>
      </div>
    </Card>
  )
}
