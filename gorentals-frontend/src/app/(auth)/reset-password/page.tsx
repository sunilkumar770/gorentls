"use client";

import { useState, useEffect } from 'react';
import Link from 'next/link';
import { useRouter } from 'next/navigation';
import { toast } from 'react-hot-toast';
import { 
  Lock, 
  ShieldCheck, 
  Eye, 
  EyeOff, 
  Check, 
  X, 
  Sparkles, 
  ArrowRight,
  ArrowLeft,
  CheckCircle2,
  AlertTriangle
} from 'lucide-react';
import { LogoMark } from '@/components/ui/Logo';
import { supabase } from '@/lib/supabase';
import { deleteTokenAction } from '@/app/actions/auth';
import { safeStorage } from '@/lib/safeStorage';

export default function ResetPasswordPage() {
  const router = useRouter();
  
  // ── States ──────────────────────────────────────────────────────────
  const [loading, setLoading] = useState(true);
  const [, setSessionChecked] = useState(false);
  const [hasSession, setHasSession] = useState(false);
  const [submitting, setSubmitting] = useState(false);
  const [step, setStep] = useState<1 | 2>(1); // 1: Form, 2: Success Redirect
  const [targetLoginPath, setTargetLoginPath] = useState('/login?reset=success');
  
  // Password states
  const [newPassword, setNewPassword] = useState('');
  const [confirmPassword, setConfirmPassword] = useState('');
  const [showPassword, setShowPassword] = useState(false);
  const [showConfirmPassword, setShowConfirmPassword] = useState(false);
  
  // Redirect countdown state
  const [redirectCountdown, setRedirectCountdown] = useState(5);

  // Check for active auth session on mount and subscribe to PASSWORD_RECOVERY events
  useEffect(() => {
    let active = true;
    const { data: { subscription } } = supabase.auth.onAuthStateChange((event, session) => {
      if (!active) return;
      if (event === 'PASSWORD_RECOVERY' || event === 'SIGNED_IN') {
        if (session) {
          setHasSession(true);
          setLoading(false);
          setSessionChecked(true);
        }
      }
    });

    const verifySession = async () => {
      try {
        const { data: { session } } = await supabase.auth.getSession();
        if (!active) return;
        setHasSession(Boolean(session));
      } catch (err) {
        console.error('[ResetPassword] Session verification error:', err);
        if (active) setHasSession(false);
      } finally {
        if (active) {
          setLoading(false);
          setSessionChecked(true);
        }
      }
    };
    verifySession();

    return () => {
      active = false;
      subscription.unsubscribe();
    };
  }, []);

  // ── Success State Redirect Effect ──────────────────────────────────
  useEffect(() => {
    let interval: NodeJS.Timeout;
    if (step === 2 && redirectCountdown > 0) {
      interval = setInterval(() => {
        setRedirectCountdown((prev) => prev - 1);
      }, 1000);
    } else if (step === 2 && redirectCountdown === 0) {
      router.replace(targetLoginPath);
    }
    return () => clearInterval(interval);
  }, [step, redirectCountdown, router, targetLoginPath]);

  // ── Password Validation Rules ──────────────────────────────────────
  const hasMinLength = newPassword.length >= 8;
  const hasNumber = /\d/.test(newPassword);
  const hasSpecialChar = /[!@#$%^&*(),.?":{}|<>]/.test(newPassword);
  const passwordsMatch = newPassword && newPassword === confirmPassword;
  const isPasswordValid = hasMinLength && hasNumber && hasSpecialChar && passwordsMatch;

  // ── Handlers ───────────────────────────────────────────────────────
  const handleResetPassword = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!isPasswordValid) {
      toast.error('Please make sure all password criteria are satisfied');
      return;
    }

    setSubmitting(true);
    try {
      // 1. Capture portal before revoking session
      let portalPath = '/login?reset=success';
      try {
        const { data: { user: currentUser } } = await supabase.auth.getUser();
        if (currentUser) {
          const { data: profile } = await supabase
            .from('users')
            .select('user_type')
            .eq('id', currentUser.id)
            .maybeSingle();
          const role = String(profile?.user_type || currentUser.app_metadata?.user_type || '')
            .replace(/^ROLE_/, '')
            .toUpperCase();
          if (role === 'ADMIN' || role === 'SUPER_ADMIN') {
            portalPath = '/admin/login?reset=success';
          }
        }
      } catch {
        // Default to /login?reset=success
      }
      setTargetLoginPath(portalPath);

      // 2. Write new password
      const { error } = await supabase.auth.updateUser({
        password: newPassword
      });

      if (error) {
        throw error;
      }

      // 3. OWASP ASVS: Globally revoke all sessions & clear httpOnly cookies before redirecting
      await supabase.auth.signOut({ scope: 'global' }).catch(() => {});
      await deleteTokenAction().catch(() => {});
      safeStorage.removeItem('gorentals_user');

      toast.success('Password updated! Please sign in with your new password.');
      setStep(2);
    } catch (error: unknown) {
      const err = error as Error;
      toast.error(err.message || 'Failed to update password');
    } finally {
      setSubmitting(false);
    }
  };

  if (loading) {
    return (
      <div className="flex min-h-dvh bg-surface-subtle items-center justify-center">
        <div className="text-center space-y-4">
          <div className="w-12 h-12 rounded-full border-4 border-brand-primary/20 border-t-brand-primary animate-spin mx-auto" />
          <p className="text-sm font-semibold text-text-secondary">Verifying reset session...</p>
        </div>
      </div>
    );
  }

  return (
    <div className="flex min-h-dvh bg-surface-subtle">
      
      {/* ── LEFT PANEL — Branding ────────────────────────────────────── */}
      <div className="hidden lg:flex lg:w-[52%] bg-brand-primary relative overflow-hidden flex-col justify-between p-14">
        {/* Ambient background glow */}
        <div className="absolute -top-32 -left-32 w-[500px] h-[500px] bg-white/5 rounded-full blur-3xl animate-pulse" />
        <div className="absolute -bottom-40 -right-20 w-[400px] h-[400px] bg-white/8 rounded-full blur-3xl" />

        {/* Logo */}
        <Link href="/" className="flex items-center gap-3 z-10">
          <div className="w-10 h-10 bg-white/20 rounded-2xl flex items-center justify-center transition-transform hover:scale-105">
            <LogoMark size={28} />
          </div>
          <span className="text-2xl font-bold text-white tracking-tight">GoRentls</span>
        </Link>

        {/* Centre Brand Information */}
        <div className="z-10 space-y-8">
          <div>
            <div className="w-20 h-20 bg-white/15 rounded-3xl flex items-center justify-center mb-8 relative">
              <Lock className="w-10 h-10 text-white" strokeWidth={1.5} />
              <div className="absolute top-0 right-0 w-4 h-4 bg-emerald-400 rounded-full border-2 border-brand-primary" />
            </div>
            <h2 className="text-5xl font-bold text-white leading-tight mb-5">
              Secure reset,<br />
              <span className="text-brand-subtle">total visibility.</span>
            </h2>
            <p className="text-indigo-100 text-lg leading-relaxed max-w-sm">
              We leverage military-grade hashing algorithms and verification systems to guard your transaction assets and rental accounts.
            </p>
          </div>

          {/* Trust pills */}
          <div className="flex flex-col gap-4">
            {[
              { icon: ShieldCheck, label: 'Secure verification link' },
              { icon: Lock,        label: 'Session-gated password update vault' },
            ].map(({ icon: Icon, label }) => (
              <div key={label} className="flex items-center gap-3 bg-white/10 rounded-2xl px-4 py-3 hover:bg-white/15 transition-all">
                <div className="w-9 h-9 bg-white/15 rounded-xl flex items-center justify-center flex-shrink-0">
                  <Icon className="w-5 h-5 text-white" strokeWidth={1.5} />
                </div>
                <p className="text-sm font-medium text-white/90">{label}</p>
              </div>
            ))}
          </div>
        </div>

        {/* Brand stats */}
        <div className="z-10 flex items-center gap-8">
          {[['SHA-256', 'Hashing'], ['SSL', 'Protected'], ['Link', 'Verified']].map(([val, lbl]) => (
            <div key={lbl} className="text-center">
              <p className="text-2xl font-bold text-white">{val}</p>
              <p className="text-xs text-white/60 mt-0.5">{lbl}</p>
            </div>
          ))}
        </div>
      </div>

      {/* ── RIGHT PANEL — Form Page ─────────────────────────────────── */}
      <div className="w-full lg:w-[48%] flex flex-col justify-center px-8 sm:px-14 xl:px-20 bg-surface-base min-h-dvh relative">
        
        {/* Decorative backdrop light */}
        <div className="absolute top-1/4 right-1/4 w-72 h-72 bg-brand-primary/5 rounded-full blur-3xl pointer-events-none" />

        {/* Mobile branding */}
        <Link href="/" className="flex items-center gap-2.5 mb-10 lg:hidden">
          <LogoMark size={32} />
          <span className="text-xl font-bold text-text-primary">GoRentls</span>
        </Link>

        <div className="max-w-md w-full relative z-10 transition-all duration-500 ease-in-out">
          
          {!hasSession ? (
            /* SESSION ERROR STATE */
            <div className="animate-in fade-in slide-in-from-bottom-5 duration-300">
              <div className="w-16 h-16 bg-status-error-bg border border-status-error-border rounded-2xl flex items-center justify-center mb-8">
                <AlertTriangle className="w-8 h-8 text-status-error-text" strokeWidth={1.5} />
              </div>

              <div className="mb-8">
                <h1 className="text-3xl font-bold text-text-primary mb-2 tracking-tight">Access Denied</h1>
                <p className="text-text-secondary leading-relaxed">
                  You must use a valid verification link to reset your password. The link might have expired or has already been used.
                </p>
              </div>

              <div className="space-y-4">
                <Link
                  href="/forgot-password"
                  className="inline-flex w-full h-12 items-center justify-center bg-brand-primary hover:bg-brand-hover text-white rounded-2xl text-sm font-bold transition-all transform active:scale-95 text-center shadow-lg"
                >
                  Request a new link
                </Link>
                <Link
                  href="/login"
                  className="inline-flex w-full h-12 items-center justify-center bg-surface-subtle hover:bg-surface-raised border border-border-subtle text-text-primary rounded-2xl text-sm font-bold transition-all text-center"
                >
                  Go to login
                </Link>
              </div>
            </div>
          ) : step === 1 ? (
            /* STEP 1: Password Form */
            <div className="animate-in fade-in slide-in-from-bottom-5 duration-300">
              <div className="w-16 h-16 bg-status-success-bg border border-status-success-border rounded-2xl flex items-center justify-center mb-8">
                <Lock className="w-8 h-8 text-status-success-text" strokeWidth={1.5} />
              </div>

              <div className="mb-8">
                <h1 className="text-3xl font-bold text-text-primary mb-2 tracking-tight">Create new password</h1>
                <p className="text-text-secondary leading-relaxed">
                  Provide a new, strong password to guard your GoRentls operational profile.
                </p>
              </div>

              <form onSubmit={handleResetPassword} className="space-y-4">
                {/* New Password */}
                <div className="space-y-1.5">
                  <label className="text-sm font-semibold text-text-primary">New password</label>
                  <div className="relative">
                    <Lock className="absolute left-4 top-1/2 -translate-y-1/2 w-5 h-5 text-text-muted" />
                    <input
                      type={showPassword ? 'text' : 'password'}
                      required
                      value={newPassword}
                      onChange={e => setNewPassword(e.target.value)}
                      placeholder="••••••••"
                      className="w-full h-12 pl-12 pr-12 bg-surface-subtle border border-border-subtle rounded-2xl text-text-primary placeholder:text-text-muted text-sm font-medium focus:outline-none focus:bg-surface-base focus:ring-2 focus:ring-brand-500/30 transition-all"
                    />
                    <button
                      type="button"
                      onClick={() => setShowPassword(!showPassword)}
                      className="absolute right-4 top-1/2 -translate-y-1/2 text-text-muted hover:text-text-primary transition-colors"
                    >
                      {showPassword ? <EyeOff className="w-5 h-5" /> : <Eye className="w-5 h-5" />}
                    </button>
                  </div>
                </div>

                {/* Confirm Password */}
                <div className="space-y-1.5">
                  <label className="text-sm font-semibold text-text-primary">Confirm new password</label>
                  <div className="relative">
                    <Lock className="absolute left-4 top-1/2 -translate-y-1/2 w-5 h-5 text-text-muted" />
                    <input
                      type={showConfirmPassword ? 'text' : 'password'}
                      required
                      value={confirmPassword}
                      onChange={e => setConfirmPassword(e.target.value)}
                      placeholder="••••••••"
                      className="w-full h-12 pl-12 pr-12 bg-surface-subtle border border-border-subtle rounded-2xl text-text-primary placeholder:text-text-muted text-sm font-medium focus:outline-none focus:bg-surface-base focus:ring-2 focus:ring-brand-500/30 transition-all"
                    />
                    <button
                      type="button"
                      onClick={() => setShowConfirmPassword(!showConfirmPassword)}
                      className="absolute right-4 top-1/2 -translate-y-1/2 text-text-muted hover:text-text-primary transition-colors"
                    >
                      {showConfirmPassword ? <EyeOff className="w-5 h-5" /> : <Eye className="w-5 h-5" />}
                    </button>
                  </div>
                </div>

                {/* Password Strength Validation Feedbacks */}
                <div className="bg-surface-subtle border border-border-subtle p-4 rounded-2xl space-y-2 mt-4">
                  <p className="text-xs font-bold text-text-primary uppercase tracking-wider">Password requirements</p>
                  
                  <div className="grid grid-cols-2 gap-2 mt-1">
                    <div className="flex items-center gap-2">
                      <div className={`w-5 h-5 rounded-full flex items-center justify-center ${hasMinLength ? 'bg-status-success-bg border border-status-success-border/30 text-status-success-text' : 'bg-surface-raised border border-border-subtle text-text-muted'}`}>
                        {hasMinLength ? <Check className="w-3.5 h-3.5" /> : <X className="w-3.5 h-3.5" />}
                      </div>
                      <span className="text-xs font-semibold text-text-secondary">Min 8 characters</span>
                    </div>

                    <div className="flex items-center gap-2">
                      <div className={`w-5 h-5 rounded-full flex items-center justify-center ${hasNumber ? 'bg-status-success-bg border border-status-success-border/30 text-status-success-text' : 'bg-surface-raised border border-border-subtle text-text-muted'}`}>
                        {hasNumber ? <Check className="w-3.5 h-3.5" /> : <X className="w-3.5 h-3.5" />}
                      </div>
                      <span className="text-xs font-semibold text-text-secondary">At least 1 digit</span>
                    </div>

                    <div className="flex items-center gap-2">
                      <div className={`w-5 h-5 rounded-full flex items-center justify-center ${hasSpecialChar ? 'bg-status-success-bg border border-status-success-border/30 text-status-success-text' : 'bg-surface-raised border border-border-subtle text-text-muted'}`}>
                        {hasSpecialChar ? <Check className="w-3.5 h-3.5" /> : <X className="w-3.5 h-3.5" />}
                      </div>
                      <span className="text-xs font-semibold text-text-secondary">1 special symbol</span>
                    </div>

                    <div className="flex items-center gap-2">
                      <div className={`w-5 h-5 rounded-full flex items-center justify-center ${passwordsMatch ? 'bg-status-success-bg border border-status-success-border/30 text-status-success-text' : 'bg-surface-raised border border-border-subtle text-text-muted'}`}>
                        {passwordsMatch ? <Check className="w-3.5 h-3.5" /> : <X className="w-3.5 h-3.5" />}
                      </div>
                      <span className="text-xs font-semibold text-text-secondary">Passwords match</span>
                    </div>
                  </div>
                </div>

                <button
                  type="submit"
                  disabled={submitting || !isPasswordValid}
                  className="w-full h-12 bg-status-success-text hover:bg-status-success-text/90 text-white rounded-2xl text-sm font-bold transition-all transform active:scale-95 flex items-center justify-center gap-2 disabled:opacity-60 shadow-lg"
                >
                  {submitting ? (
                    <div className="w-5 h-5 rounded-full border-2 border-white/40 border-t-white animate-spin" />
                  ) : (
                    <>
                      <span>Secure Reset Password</span>
                      <Sparkles className="w-4 h-4 text-white" />
                    </>
                  )}
                </button>
              </form>
            </div>
          ) : (
            /* STEP 2: Success Redirection */
            <div className="animate-in zoom-in-95 duration-400 text-center">
              <div className="w-24 h-24 bg-status-success-bg border border-status-success-border rounded-3xl flex items-center justify-center mx-auto mb-8 shadow-inner relative">
                <CheckCircle2 className="w-12 h-12 text-status-success-text animate-bounce" strokeWidth={1.5} />
                <div className="absolute top-2 right-2 w-3.5 h-3.5 bg-emerald-400 rounded-full animate-ping" />
              </div>

              <h2 className="text-3xl font-bold text-text-primary mb-3 tracking-tight">Security Vault Restored</h2>
              <p className="text-text-secondary leading-relaxed max-w-sm mx-auto mb-8">
                Your new password has been successfully written to your profile database. Returning to the secure gateway interface shortly.
              </p>

              {/* Graphical countdown bar */}
              <div className="w-full bg-surface-subtle border border-border-subtle h-2 rounded-full overflow-hidden mb-6">
                <div 
                  className="bg-status-success-text h-full transition-all duration-1000 ease-linear rounded-full"
                  style={{ width: `${(redirectCountdown / 5) * 100}%` }}
                />
              </div>

              <p className="text-xs font-bold text-status-success-text bg-status-success-bg border border-status-success-border/50 py-1.5 px-3 rounded-full inline-block">
                Auto redirecting in {redirectCountdown}s...
              </p>

              <div className="mt-8">
                <Link
                  href={targetLoginPath}
                  className="inline-flex items-center gap-2 text-sm font-bold text-brand-primary hover:text-brand-hover transition-colors"
                >
                  Return to secure gateway immediately
                  <ArrowRight className="w-4 h-4" />
                </Link>
              </div>
            </div>
          )}

          {/* Back button */}
          {step === 1 && (
            <div className="mt-10 pt-8" style={{ borderTop: '1px solid var(--border-subtle)' }}>
              <Link
                href="/login"
                className="inline-flex items-center gap-2 text-sm font-semibold text-text-secondary hover:text-brand-primary transition-colors"
              >
                <ArrowLeft className="w-4 h-4" />
                Back to sign in
              </Link>
            </div>
          )}
        </div>
      </div>
    </div>
  );
}
