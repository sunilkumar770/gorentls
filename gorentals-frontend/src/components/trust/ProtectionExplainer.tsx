"use client";

import { useEffect } from "react";
import { ShieldCheck, Lock, UserCheck, Clock, X } from "lucide-react";

interface ProtectionExplainerProps {
  isOpen: boolean;
  onClose: () => void;
}

export default function ProtectionExplainer({ isOpen, onClose }: ProtectionExplainerProps) {
  // Prevent background scroll when open
  useEffect(() => {
    if (isOpen) {
      document.body.style.overflow = "hidden";
    } else {
      document.body.style.overflow = "";
    }
    return () => {
      document.body.style.overflow = "";
    };
  }, [isOpen]);

  if (!isOpen) return null;

  return (
    <div className="fixed inset-0 z-[100] flex items-end sm:items-center justify-center p-0 sm:p-4 transition-opacity duration-300">
      {/* Backdrop */}
      <div 
        className="absolute inset-0 bg-black/60 backdrop-blur-sm transition-opacity" 
        onClick={onClose} 
      />

      {/* Drawer / Modal Container */}
      <div className="relative w-full sm:max-w-lg bg-card rounded-t-[2rem] sm:rounded-[2rem] shadow-[0_-12px_40px_rgba(37,25,19,0.15)] sm:shadow-[0_24px_64px_rgba(37,25,19,0.12)] border-t sm:border border-border-subtle overflow-hidden max-h-[90vh] flex flex-col transform translate-y-0 sm:scale-100 transition-all duration-300 ease-out animate-in slide-in-from-bottom sm:zoom-in-95">
        
        {/* Header Drag Handle for Mobile */}
        <div className="flex justify-center py-3 sm:hidden shrink-0">
          <div className="w-12 h-1.5 bg-slate-200 dark:bg-slate-800 rounded-full" />
        </div>

        {/* Close Button */}
        <button 
          onClick={onClose}
          className="absolute right-6 top-6 sm:top-6 w-9 h-9 bg-subtle hover:bg-slate-100 dark:hover:bg-slate-800 rounded-full flex items-center justify-center text-muted transition-colors active:scale-90"
        >
          <X className="w-4 h-4" />
        </button>

        {/* Scrollable Content */}
        <div className="px-6 pb-8 pt-4 sm:p-8 overflow-y-auto space-y-6">
          <div className="text-center sm:text-left space-y-2">
            <div className="inline-flex w-14 h-14 bg-indigo-50 dark:bg-indigo-950/40 rounded-2xl items-center justify-center text-indigo-600 mb-2">
              <ShieldCheck className="w-8 h-8" />
            </div>
            <h2 className="text-2xl font-black text-text tracking-tight">GoRentls Protection Plan</h2>
            <p className="text-sm text-muted">Your safety, trust, and peace of mind are our absolute priorities.</p>
          </div>

          <div className="space-y-4 pt-2">
            {/* Escrow */}
            <div className="flex gap-4 items-start p-4 bg-indigo-50/30 dark:bg-indigo-950/10 rounded-2xl border border-indigo-100/30">
              <div className="w-10 h-10 bg-indigo-50 dark:bg-indigo-950/50 rounded-xl flex items-center justify-center text-indigo-600 shrink-0">
                <Lock className="w-5 h-5" />
              </div>
              <div className="space-y-1">
                <h3 className="font-bold text-text text-sm">Secured Escrow Payments</h3>
                <p className="text-xs text-muted leading-relaxed">
                  Renter funds are held safely by GoRentls. The daily payout is only released to the owner after you pick up and verify vehicle condition and start your ride.
                </p>
              </div>
            </div>

            {/* Damage Cover */}
            <div className="flex gap-4 items-start p-4 bg-violet-50/30 dark:bg-violet-950/10 rounded-2xl border border-violet-100/30">
              <div className="w-10 h-10 bg-violet-50 dark:bg-violet-950/50 rounded-xl flex items-center justify-center text-violet-600 shrink-0">
                <ShieldCheck className="w-5 h-5" />
              </div>
              <div className="space-y-1">
                <h3 className="font-bold text-text text-sm">GoRentls Damage Shield</h3>
                <p className="text-xs text-muted leading-relaxed">
                  Rent with confidence. Renter is protected against minor accidental scratches and operational issues up to ₹5,000.
                </p>
              </div>
            </div>

            {/* KYC Verified */}
            <div className="flex gap-4 items-start p-4 bg-emerald-50/30 dark:bg-emerald-950/10 rounded-2xl border border-emerald-100/30">
              <div className="w-10 h-10 bg-emerald-50 dark:bg-emerald-950/50 rounded-xl flex items-center justify-center text-emerald-600 shrink-0">
                <UserCheck className="w-5 h-5" />
              </div>
              <div className="space-y-1">
                <h3 className="font-bold text-text text-sm">100% KYC Approved Owners</h3>
                <p className="text-xs text-muted leading-relaxed">
                  Every owner listing commercial vehicles on GoRentls has completed thorough identity verification and bank confirmation to prevent fraud.
                </p>
              </div>
            </div>

            {/* Instant Return */}
            <div className="flex gap-4 items-start p-4 bg-amber-50/30 dark:bg-amber-950/10 rounded-2xl border border-amber-100/30">
              <div className="w-10 h-10 bg-amber-50 dark:bg-amber-950/50 rounded-xl flex items-center justify-center text-amber-600 shrink-0">
                <Clock className="w-5 h-5" />
              </div>
              <div className="space-y-1">
                <h3 className="font-bold text-text text-sm">Instant Return Policy</h3>
                <p className="text-xs text-muted leading-relaxed">
                  If the owner cancels your booking, or if the item is not as described upon pickup, your full rental amount + deposit is refunded instantly.
                </p>
              </div>
            </div>
          </div>

          <div className="pt-4 flex flex-col gap-3">
            <button 
              onClick={onClose}
              className="w-full h-12 bg-indigo-600 hover:bg-indigo-700 text-white rounded-xl font-bold text-sm transition-all active:scale-[0.98] shadow-md shadow-indigo-100 dark:shadow-none"
            >
              Got it, thanks!
            </button>
          </div>
        </div>

        {/* Safe Area Padding for Mobile Bottom */}
        <div className="h-6 sm:hidden bg-card shrink-0" />
      </div>
    </div>
  );
}
