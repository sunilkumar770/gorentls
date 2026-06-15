'use client'

import { useState, useTransition } from 'react'
import { Card } from '@/components/ui/Card'
import { Typography } from '@/components/ui/Typography'
import { toast } from 'react-hot-toast'
import { Sparkles, Shield, Clock, Loader2 } from 'lucide-react'
import { supabase } from '@/lib/supabase'

interface AutoApproveToggleProps {
  initialState: boolean
  userId: string
}

export function AutoApproveToggle({ initialState, userId }: AutoApproveToggleProps) {
  const [enabled, setEnabled] = useState<boolean>(initialState)
  const [isPending, startTransition] = useTransition()

  const handleToggleStateMutation = async () => {
    const targetState = !enabled

    // 1. Trigger instant optimistic state switch update on screen to capture instant tactile response
    setEnabled(targetState)

    // 2. Wrap database network execution within non-blocking transition lane
    startTransition(async () => {
      try {
        const { error } = await supabase
          .from('user_settings')
          .upsert({
            user_id: userId,
            auto_approve_bookings: targetState
          })

        if (error) throw error

        toast.success(
          targetState
            ? '⚡ Instant Booking Enabled! All incoming requests will be approved instantly.'
            : '🔒 Manual Booking Enabled. You will review all requests manually.'
        )
      } catch (err: any) {
        console.error('[AutoApproveToggle] Reversal rollback:', err.message || err)
        // 3. Rollback: Instantly revert state
        setEnabled(!targetState)
        toast.error('Network synchronization failure. State reverted safely.')
      }
    })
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

          <Typography variant="h3" className="text-white font-extrabold tracking-tight animate-in slide-in-from-left duration-500">
            Instant Booking Approval
          </Typography>

          <Typography variant="body-sm" className="text-slate-300 leading-relaxed font-medium">
            Automate your rental pipeline. Let renters book instantly when your gear is available, or manually verify each inquiry to match your schedule.
          </Typography>
        </div>

        {/* The Premium Toggle Switch */}
        <div className="flex flex-col items-center sm:items-end justify-center shrink-0">
          <button
            onClick={handleToggleStateMutation}
            disabled={isPending}
            className={`w-20 h-10 rounded-full p-1 transition-all duration-500 focus:outline-none focus:ring-4 focus:ring-indigo-500/30 ${
              enabled ? 'bg-gradient-to-r from-emerald-500 to-teal-500' : 'bg-slate-700'
            } relative shadow-lg ${isPending ? 'opacity-70 cursor-not-allowed' : 'cursor-pointer'}`}
            aria-label="Toggle Instant Booking"
          >
            <div
              className={`w-8 h-8 rounded-full bg-white shadow-md transform transition-transform duration-500 flex items-center justify-center ${
                enabled ? 'translate-x-10' : 'translate-x-0'
              }`}
            >
              {isPending ? (
                <Loader2 className="w-4 h-4 text-indigo-600 animate-spin" />
              ) : (
                <span className={`w-2 h-2 rounded-full ${enabled ? 'bg-emerald-500' : 'bg-slate-400'}`} />
              )}
            </div>
          </button>
          
          <div className="mt-3 flex gap-2">
            <span className={`text-[10px] px-2.5 py-0.5 rounded-full font-extrabold uppercase tracking-wider border transition-all duration-350 ${
              !enabled 
                ? 'bg-indigo-500/20 text-indigo-300 border-indigo-500/40' 
                : 'bg-slate-800/50 text-slate-500 border-slate-700/30'
            }`}>
              Manual Review
            </span>
            <span className={`text-[10px] px-2.5 py-0.5 rounded-full font-extrabold uppercase tracking-wider border transition-all duration-350 ${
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
        <div
          onClick={() => !enabled && handleToggleStateMutation()}
          className={`flex gap-4 p-4 rounded-xl transition-all duration-300 cursor-pointer ${
            enabled 
              ? 'bg-white/5 border border-emerald-500/30 shadow-md shadow-emerald-500/5 scale-[1.02]' 
              : 'hover:bg-white/5 border border-transparent'
          }`}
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
        </div>

        <div
          onClick={() => enabled && handleToggleStateMutation()}
          className={`flex gap-4 p-4 rounded-xl transition-all duration-300 cursor-pointer ${
            !enabled 
              ? 'bg-white/5 border border-indigo-500/30 shadow-md shadow-indigo-500/5 scale-[1.02]' 
              : 'hover:bg-white/5 border border-transparent'
          }`}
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
        </div>
      </div>
    </Card>
  )
}
