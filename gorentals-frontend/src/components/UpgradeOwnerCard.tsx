'use client';

import { useState } from 'react';
import Link from 'next/link';
import { authService } from '@/services/auth';
import { ArrowLeft, ArrowRight, Loader2, ShieldAlert } from 'lucide-react';

/**
 * UpgradeOwnerCard
 *
 * Shown on /create-listing when the logged-in user has role RENTER.
 * Safe transition component that logs out RENTER cleanly before guiding them to OWNER registration.
 */
export default function UpgradeOwnerCard() {
  const [loading, setLoading] = useState(false);

  const handleRegisterAsOwner = async () => {
    try {
      setLoading(true);
      // Cleanly logout the current renter session to prevent state conflicts
      await authService.logout();
      // Hard redirect to clear any residual client state
      window.location.href = '/signup?role=OWNER';
    } catch (error) {
      console.error('Failed to logout renter session:', error);
      window.location.href = '/signup?role=OWNER';
    }
  };

  return (
    <div className="min-h-screen bg-[var(--bg)] flex items-center justify-center px-4 py-12 transition-colors duration-200">
      <div className="bg-[var(--bg-card)] rounded-2xl border border-[var(--border)] shadow-xl p-8 max-w-md w-full text-center transition-all duration-300 transform hover:scale-[1.01]">
        
        {/* Icon */}
        <div className="w-16 h-16 bg-brand-primary/10 text-brand-primary rounded-full flex items-center justify-center mx-auto mb-5 animate-pulse">
          <ShieldAlert className="w-8 h-8" />
        </div>

        {/* Heading */}
        <h2 className="text-2xl font-bold text-[var(--text)] mb-3 tracking-tight">
          Owner Account Required
        </h2>

        {/* Body */}
        <p className="text-[var(--text-muted)] text-sm leading-relaxed mb-6 px-2">
          Listing items on GoRentals requires an **Owner account**. 
          Your current account is registered as a **Renter** and cannot be upgraded directly.
          <br /><br />
          Clicking below will safely log you out of your current session so you can register a dedicated Owner account.
        </p>

        {/* Primary CTA */}
        <button
          onClick={handleRegisterAsOwner}
          disabled={loading}
          className="flex items-center justify-center gap-2 w-full bg-brand-primary hover:bg-brand-hover disabled:bg-brand-primary/50 text-white font-semibold text-sm py-3.5 px-6 rounded-xl transition-all shadow-md hover:shadow-lg active:scale-[0.98] disabled:cursor-not-allowed cursor-pointer"
        >
          {loading ? (
            <>
              <Loader2 className="w-4 h-4 animate-spin" />
              Transitioning Session...
            </>
          ) : (
            <>
              Register as Owner
              <ArrowRight className="w-4 h-4" />
            </>
          )}
        </button>

        {/* Secondary — go back */}
        <Link
          href="/"
          className="flex items-center justify-center gap-1.5 mt-4 text-sm text-[var(--text-muted)] hover:text-[var(--text)] transition-colors duration-200"
        >
          <ArrowLeft className="w-4 h-4" />
          Back to home
        </Link>

      </div>
    </div>
  );
}

