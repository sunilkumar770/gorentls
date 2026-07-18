import { useState } from 'react';
import Link from 'next/link';
import { useRouter } from 'next/navigation';
import { toast } from 'react-hot-toast';
import { supabase } from '@/lib/supabase';
import { useAuth } from '@/hooks/useAuth';
import { authService } from '@/services/auth';
import { upgradeToOwnerAction } from '@/app/actions/auth';
import { ArrowLeft, ArrowRight, Loader2, ShieldCheck } from 'lucide-react';

/**
 * UpgradeOwnerCard
 *
 * Shown on /create-listing when the logged-in user has role RENTER.
 * Allows renter to upgrade to OWNER instantly without logging out.
 */
export default function UpgradeOwnerCard() {
  const [upgrading, setUpgrading] = useState(false);
  const [loggingOut, setLoggingOut] = useState(false);
  const { refreshUser } = useAuth();
  const router = useRouter();

  const handleUpgradeToOwner = async () => {
    try {
      setUpgrading(true);
      const res = await upgradeToOwnerAction();
      if (res?.error) {
        toast.error(res.error);
        setUpgrading(false);
        return;
      }
      
      // Refresh the session JWT to get updated custom claims
      const { error: refreshError } = await supabase.auth.refreshSession();
      if (refreshError) {
        console.warn('Failed to refresh Supabase session:', refreshError);
      }
      
      // Sync local AuthContext state
      await refreshUser();
      
      toast.success('Successfully upgraded to Rental Store Owner!');
      
      // Perform a hard page reload to ensure all middleware/context states are active
      window.location.href = '/create-listing';
    } catch (error: any) {
      console.error('Failed to upgrade account:', error);
      toast.error(error?.message || 'Failed to upgrade account');
      setUpgrading(false);
    }
  };

  const handleRegisterAsOwner = async () => {
    try {
      setLoggingOut(true);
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
          <ShieldCheck className="w-8 h-8" />
        </div>

        {/* Heading */}
        <h2 className="text-2xl font-bold text-[var(--text)] mb-3 tracking-tight">
          Become a Rental Store Owner
        </h2>

        {/* Body */}
        <p className="text-[var(--text-muted)] text-sm leading-relaxed mb-6 px-2">
          To start listing and renting out your gear, you need to transition your current account to a <strong>Rental Store Owner</strong> account. 
          <br /><br />
          This transition is instant and does not require logging out or changing your Google login.
        </p>

        {/* Action CTAs */}
        <div className="space-y-3">
          <button
            onClick={handleUpgradeToOwner}
            disabled={upgrading || loggingOut}
            className="flex items-center justify-center gap-2 w-full bg-brand-primary hover:bg-brand-hover disabled:bg-brand-primary/50 text-white font-semibold text-sm py-3.5 px-6 rounded-xl transition-all shadow-md hover:shadow-lg active:scale-[0.98] disabled:cursor-not-allowed cursor-pointer"
          >
            {upgrading ? (
              <>
                <Loader2 className="w-4 h-4 animate-spin" />
                Upgrading Account...
              </>
            ) : (
              <>
                Upgrade to Rental Store Owner
                <ArrowRight className="w-4 h-4" />
              </>
            )}
          </button>

          <button
            onClick={handleRegisterAsOwner}
            disabled={upgrading || loggingOut}
            className="flex items-center justify-center gap-2 w-full bg-transparent hover:bg-[var(--border)] disabled:opacity-50 text-[var(--text)] border border-[var(--border)] font-semibold text-xs py-3 px-6 rounded-xl transition-all active:scale-[0.98] cursor-pointer"
          >
            {loggingOut ? (
              <>
                <Loader2 className="w-3.5 h-3.5 animate-spin" />
                Logging out...
              </>
            ) : (
              'Log out to register a new account'
            )}
          </button>
        </div>

        {/* Secondary — go back */}
        <Link
          href="/"
          className="flex items-center justify-center gap-1.5 mt-5 text-sm text-[var(--text-muted)] hover:text-[var(--text)] transition-colors duration-200"
        >
          <ArrowLeft className="w-4 h-4" />
          Back to home
        </Link>

      </div>
    </div>
  );
}

