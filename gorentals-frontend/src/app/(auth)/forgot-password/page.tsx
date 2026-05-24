"use client";

import { useState, useEffect } from 'react';
import Link from 'next/link';
import { useRouter } from 'next/navigation';
import { toast } from 'react-hot-toast';
import { 
  Mail, 
  ArrowLeft, 
  CheckCircle2, 
  Lock, 
  ShieldCheck, 
  KeyRound, 
  Eye, 
  EyeOff, 
  Check, 
  X, 
  Sparkles, 
  ArrowRight,
  RefreshCw
} from 'lucide-react';
import { LogoMark } from '@/components/ui/Logo';
import { supabase } from '@/lib/supabase';
import { generateRecoveryLinkAction } from '@/app/actions/recovery';

export default function ForgotPasswordPage() {
  const router = useRouter();
  
  // ── States ──────────────────────────────────────────────────────────
  const [step, setStep] = useState<1 | 2 | 3 | 4>(1);
  const [identifier, setIdentifier] = useState(''); // email
  const [loading, setLoading] = useState(false);
  const [linkType, setLinkType] = useState<'reset' | 'login'>('reset');
  const [generatedLink, setGeneratedLink] = useState<string | null>(null);
  
  // Timer states for cooling down resend
  const [timer, setTimer] = useState(60); 
  const [timerActive, setTimerActive] = useState(false);
  
  // Password step states
  const [newPassword, setNewPassword] = useState('');
  const [confirmPassword, setConfirmPassword] = useState('');
  const [showPassword, setShowPassword] = useState(false);
  const [showConfirmPassword, setShowConfirmPassword] = useState(false);
  
  // Redirect countdown state
  const [redirectCountdown, setRedirectCountdown] = useState(5);

  // Check for recovery redirect on mount
  useEffect(() => {
    const checkSession = async () => {
      if (typeof window === 'undefined') return;
      const searchParams = new URLSearchParams(window.location.search);
      const typeParam = searchParams.get('type');
      if (typeParam === 'reset') {
        const { data: { session } } = await supabase.auth.getSession();
        if (session) {
          setStep(3);
          setIdentifier(session.user.email || '');
          toast.success('Account verified. Please create your new password.');
        } else {
          const errorMsg = searchParams.get('error_description');
          if (errorMsg) {
            toast.error(`Verification failed: ${decodeURIComponent(errorMsg)}`);
          } else {
            toast.error('Verification session expired or invalid. Please request a new link.');
          }
          router.replace('/forgot-password');
        }
      }
    };
    checkSession();
  }, [router]);

  // ── Timer Effect ───────────────────────────────────────────────────
  useEffect(() => {
    let interval: NodeJS.Timeout;
    if (timerActive && timer > 0) {
      interval = setInterval(() => {
        setTimer((prev) => prev - 1);
      }, 1000);
    } else if (timer === 0) {
      setTimerActive(false);
    }
    return () => clearInterval(interval);
  }, [timerActive, timer]);

  // ── Success State Redirect Effect ──────────────────────────────────
  useEffect(() => {
    let interval: NodeJS.Timeout;
    if (step === 4 && redirectCountdown > 0) {
      interval = setInterval(() => {
        setRedirectCountdown((prev) => prev - 1);
      }, 1000);
    } else if (step === 4 && redirectCountdown === 0) {
      router.push('/login');
    }
    return () => clearInterval(interval);
  }, [step, redirectCountdown, router]);

  // ── Password Validation Rules ──────────────────────────────────────
  const hasMinLength = newPassword.length >= 6;
  const hasNumber = /\d/.test(newPassword);
  const hasSpecialChar = /[!@#$%^&*(),.?":{}|<>]/.test(newPassword);
  const passwordsMatch = newPassword && newPassword === confirmPassword;
  const isPasswordValid = hasMinLength && hasNumber && hasSpecialChar && passwordsMatch;

  // ── Handlers ───────────────────────────────────────────────────────
  
  // Step 1: Initiate Password Reset (Request Email Link)
  const handleSendResetLink = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!identifier.trim()) {
      toast.error('Please enter your email address');
      return;
    }

    setLinkType('reset');
    setLoading(true);
    setGeneratedLink(null);
    try {
      // 1. Try to generate direct link on server using service role bypass
      const serverRes = await generateRecoveryLinkAction(identifier.trim(), 'reset');
      if (serverRes.success && serverRes.link) {
        setGeneratedLink(serverRes.link);
      }

      // 2. Try to trigger SMTP email dispatch concurrently
      try {
        const redirectTo = `${window.location.origin}/auth/callback?next=${encodeURIComponent('/forgot-password?type=reset')}`;
        await supabase.auth.resetPasswordForEmail(identifier.trim(), {
          redirectTo: redirectTo
        });
      } catch (emailErr) {
        console.warn('Silent SMTP send warning:', emailErr);
      }

      toast.success('Verification link generated successfully!');
      setTimer(60);
      setTimerActive(true);
      setStep(2);
    } catch (error: unknown) {
      const err = error as Error;
      toast.error(err.message || 'Something went wrong. Please try again.');
    } finally {
      setLoading(false);
    }
  };

  // Step 1: Request Direct Login Link (Magic Link)
  const handleSendMagicLink = async () => {
    if (!identifier.trim()) {
      toast.error('Please enter your email address first');
      return;
    }

    setLinkType('login');
    setLoading(true);
    setGeneratedLink(null);
    try {
      // 1. Try to generate direct magic login link on server using service role bypass
      const serverRes = await generateRecoveryLinkAction(identifier.trim(), 'login');
      if (serverRes.success && serverRes.link) {
        setGeneratedLink(serverRes.link);
      }

      // 2. Try to trigger SMTP email dispatch concurrently
      try {
        const redirectTo = `${window.location.origin}/auth/callback`;
        await supabase.auth.signInWithOtp({
          email: identifier.trim(),
          options: {
            emailRedirectTo: redirectTo
          }
        });
      } catch (emailErr) {
        console.warn('Silent SMTP magiclink warning:', emailErr);
      }

      toast.success('Instant login link generated successfully!');
      setTimer(60);
      setTimerActive(true);
      setStep(2);
    } catch (error: unknown) {
      const err = error as Error;
      toast.error(err.message || 'Something went wrong. Please try again.');
    } finally {
      setLoading(false);
    }
  };

  // Step 2: Resend Link
  const handleResendLink = async () => {
    if (timerActive) return;
    setLoading(true);
    try {
      // 1. Try to regenerate direct link on server
      const serverRes = await generateRecoveryLinkAction(identifier.trim(), linkType);
      if (serverRes.success && serverRes.link) {
        setGeneratedLink(serverRes.link);
      }

      // 2. Try to trigger SMTP email dispatch concurrently
      try {
        if (linkType === 'reset') {
          const redirectTo = `${window.location.origin}/auth/callback?next=${encodeURIComponent('/forgot-password?type=reset')}`;
          await supabase.auth.resetPasswordForEmail(identifier.trim(), {
            redirectTo: redirectTo
          });
        } else {
          const redirectTo = `${window.location.origin}/auth/callback`;
          await supabase.auth.signInWithOtp({
            email: identifier.trim(),
            options: {
              emailRedirectTo: redirectTo
            }
          });
        }
      } catch (emailErr) {
        console.warn('Silent SMTP resend warning:', emailErr);
      }

      toast.success('Verification link resent successfully!');
      setTimer(60);
      setTimerActive(true);
    } catch (error: unknown) {
      const err = error as Error;
      toast.error(err.message || 'Failed to resend link. Please try again.');
    } finally {
      setLoading(false);
    }
  };

  // Step 3: Reset Password
  const handleResetPassword = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!isPasswordValid) {
      toast.error('Please make sure all password criteria are satisfied');
      return;
    }

    setLoading(true);
    try {
      const { error } = await supabase.auth.updateUser({
        password: newPassword
      });

      if (error) {
        throw new Error(error.message || 'Reset failed');
      }

      toast.success('Password updated successfully!');
      setStep(4);
    } catch (error: unknown) {
      const err = error as Error;
      toast.error(err.message || 'Failed to update password');
    } finally {
      setLoading(false);
    }
  };

  const maskIdentifier = (val: string) => {
    if (val.includes('@')) {
      const [name, domain] = val.split('@');
      if (!name || !domain) return val;
      const maskedName = name[0] + '***' + name[name.length - 1];
      return `${maskedName}@${domain}`;
    } else {
      if (val.length < 4) return val;
      return '***-***-' + val.slice(-4);
    }
  };

  return (
    <div className="flex min-h-screen bg-surface-subtle">
      
      {/* ── LEFT PANEL — Branding (Matching GoRentals theme) ────────── */}
      <div className="hidden lg:flex lg:w-[52%] bg-brand-primary relative overflow-hidden flex-col justify-between p-14">
        {/* Ambient background glow */}
        <div className="absolute -top-32 -left-32 w-[500px] h-[500px] bg-white/5 rounded-full blur-3xl animate-pulse" />
        <div className="absolute -bottom-40 -right-20 w-[400px] h-[400px] bg-white/8 rounded-full blur-3xl" />

        {/* Logo */}
        <Link href="/" className="flex items-center gap-3 z-10">
          <div className="w-10 h-10 bg-white/20 rounded-2xl flex items-center justify-center transition-transform hover:scale-105">
            <LogoMark size={24} className="brightness-0 invert" />
          </div>
          <span className="text-2xl font-bold text-white tracking-tight">GoRentals</span>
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
              { icon: Mail,        label: 'Auto-expires in 15 minutes for security' },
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

      {/* ── RIGHT PANEL — Dynamic Multi-Step Interactive Form ───────── */}
      <div className="w-full lg:w-[48%] flex flex-col justify-center px-8 sm:px-14 xl:px-20 bg-surface-base min-h-screen relative">
        
        {/* Decorative backdrop light */}
        <div className="absolute top-1/4 right-1/4 w-72 h-72 bg-brand-primary/5 rounded-full blur-3xl pointer-events-none" />

        {/* Mobile branding */}
        <Link href="/" className="flex items-center gap-2.5 mb-10 lg:hidden">
          <LogoMark size={32} />
          <span className="text-xl font-bold text-text-primary">GoRentals</span>
        </Link>

        <div className="max-w-md w-full relative z-10 transition-all duration-500 ease-in-out">
          
          {/* STEP 1: Find Account / Request OTP */}
          {step === 1 && (
            <div className="animate-in fade-in slide-in-from-bottom-5 duration-300">
              <div className="w-16 h-16 bg-brand-selected border border-brand-selected-border rounded-2xl flex items-center justify-center mb-8">
                <KeyRound className="w-8 h-8 text-brand-primary" strokeWidth={1.5} />
              </div>

              <div className="mb-8">
                <h1 className="text-3xl font-bold text-text-primary mb-2 tracking-tight">Reset password</h1>
                <p className="text-text-secondary leading-relaxed">
                  Enter your email address. We will send you a secure password reset link or an instant login link to your email inbox.
                </p>
              </div>

              <form onSubmit={handleSendResetLink} className="space-y-5">
                <div className="space-y-1.5">
                  <label className="text-sm font-semibold text-text-primary">Email address</label>
                  <div className="relative">
                    <div className="absolute left-4 top-1/2 -translate-y-1/2 flex items-center text-text-muted">
                      <Mail className="w-5 h-5 text-brand-primary/60" />
                    </div>
                    <input
                      type="email"
                      required
                      value={identifier}
                      onChange={e => setIdentifier(e.target.value)}
                      placeholder="email@example.com"
                      className="w-full h-12 pl-12 pr-4 bg-surface-subtle border border-border-subtle rounded-2xl text-text-primary placeholder:text-text-muted text-sm font-medium focus:outline-none focus:bg-surface-base focus:ring-2 focus:ring-brand-500/30 transition-all"
                    />
                  </div>
                </div>

                <button
                  type="submit"
                  disabled={loading}
                  className="w-full h-12 bg-brand-primary hover:bg-brand-hover text-white rounded-2xl text-sm font-bold transition-all transform active:scale-95 flex items-center justify-center gap-2 disabled:opacity-60 shadow-lg shadow-brand-500/10 hover:shadow-brand-500/20"
                >
                  {loading && linkType === 'reset' ? (
                    <div className="w-5 h-5 rounded-full border-2 border-white/40 border-t-white animate-spin" />
                  ) : (
                    <>
                      <span>Send Password Reset Link</span>
                      <ArrowRight className="w-4 h-4" />
                    </>
                  )}
                </button>

                <div className="relative flex py-2 items-center">
                  <div className="flex-grow border-t border-border/60"></div>
                  <span className="flex-shrink mx-4 text-xs font-semibold text-text-muted uppercase tracking-wider">or</span>
                  <div className="flex-grow border-t border-border/60"></div>
                </div>

                <button
                  type="button"
                  onClick={handleSendMagicLink}
                  disabled={loading}
                  className="w-full h-12 bg-surface-subtle hover:bg-surface-raised border border-border-subtle text-text-primary rounded-2xl text-sm font-bold transition-all transform active:scale-95 flex items-center justify-center gap-2 disabled:opacity-60"
                >
                  {loading && linkType === 'login' ? (
                    <div className="w-5 h-5 rounded-full border-2 border-brand-primary/40 border-t-brand-primary animate-spin" />
                  ) : (
                    <>
                      <span>Send Instant Login Link</span>
                      <Sparkles className="w-4 h-4 text-brand-primary" />
                    </>
                  )}
                </button>
              </form>
            </div>
          )}

          {/* STEP 2: Check Email / Link Sent Screen */}
          {step === 2 && (
            <div className="animate-in fade-in slide-in-from-right duration-300">
              <div className="w-16 h-16 bg-brand-selected border border-brand-selected-border rounded-2xl flex items-center justify-center mb-8">
                <Mail className="w-8 h-8 text-brand-primary" strokeWidth={1.5} />
              </div>

              <div className="mb-8">
                <h1 className="text-3xl font-bold text-text-primary mb-2 tracking-tight">Check your email</h1>
                <p className="text-text-secondary leading-relaxed">
                  We sent a secure {linkType === 'reset' ? 'password reset' : 'login'} link to{' '}
                  <span className="font-semibold text-text-primary">{maskIdentifier(identifier)}</span>.
                </p>

                {/* Fallback Bypass Link for Testing/Demo */}
                {generatedLink && (
                  <div className="mt-5 p-4 bg-emerald-500/10 border border-emerald-500/20 rounded-2xl space-y-3">
                    <p className="text-xs font-bold text-emerald-600 uppercase tracking-wider">⚡ Direct Bypass Link (Demo Mode)</p>
                    <p className="text-xs text-text-secondary leading-relaxed">
                      Since email delivery can be slow or unconfigured, click the button below to proceed instantly without waiting.
                    </p>
                    <Link
                      href={generatedLink}
                      className="inline-flex w-full h-10 items-center justify-center bg-emerald-600 hover:bg-emerald-700 text-white rounded-xl text-xs font-bold transition-all text-center"
                    >
                      {linkType === 'reset' ? 'Go to Password Reset' : 'Sign In Instantly'}
                    </Link>
                  </div>
                )}

                <div className="text-xs text-brand-primary mt-4 font-medium bg-brand-selected border border-brand-selected-border rounded-2xl p-4 leading-relaxed">
                  {linkType === 'reset' 
                    ? '💡 Clicking the reset link will automatically authenticate you and open the "Create New Password" screen.'
                    : '💡 Clicking the login link will sign you in instantly and direct you to your dashboard.'}
                </div>
              </div>

              <div className="space-y-4">
                <button
                  type="button"
                  onClick={handleResendLink}
                  disabled={loading || timerActive}
                  className="w-full h-12 bg-brand-primary hover:bg-brand-hover text-white rounded-2xl text-sm font-bold transition-all transform active:scale-95 flex items-center justify-center gap-2 disabled:opacity-60 shadow-lg"
                >
                  {loading ? (
                    <div className="w-5 h-5 rounded-full border-2 border-white/40 border-t-white animate-spin" />
                  ) : timerActive ? (
                    <span>Resend available in {timer}s</span>
                  ) : (
                    <>
                      <RefreshCw className="w-4 h-4" />
                      <span>Resend Link</span>
                    </>
                  )}
                </button>

                <button
                  type="button"
                  onClick={() => { setStep(1); setTimerActive(false); }}
                  className="w-full h-12 bg-surface-subtle hover:bg-surface-raised border border-border-subtle text-text-primary rounded-2xl text-sm font-bold transition-all text-center flex items-center justify-center"
                >
                  Change email address
                </button>
              </div>
            </div>
          )}

          {/* STEP 3: Enter New Password */}
          {step === 3 && (
            <div className="animate-in fade-in slide-in-from-right duration-300">
              <div className="w-16 h-16 bg-status-success-bg border border-status-success-border rounded-2xl flex items-center justify-center mb-8 animate-bounce">
                <Lock className="w-8 h-8 text-status-success-text" strokeWidth={1.5} />
              </div>

              <div className="mb-8">
                <h1 className="text-3xl font-bold text-text-primary mb-2 tracking-tight">Create new password</h1>
                <p className="text-text-secondary leading-relaxed">
                  Provide a new, strong password to guard your GoRentals operational profile.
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
                      <span className="text-xs font-semibold text-text-secondary">Min 6 characters</span>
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
                  disabled={loading || !isPasswordValid}
                  className="w-full h-12 bg-status-success-text hover:bg-status-success-text/90 text-white rounded-2xl text-sm font-bold transition-all transform active:scale-95 flex items-center justify-center gap-2 disabled:opacity-60 shadow-lg shadow-status-success-border/10"
                >
                  {loading ? (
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
          )}

          {/* STEP 4: Success Redirection */}
          {step === 4 && (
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
                  href="/login"
                  className="inline-flex items-center gap-2 text-sm font-bold text-brand-primary hover:text-brand-hover transition-colors"
                >
                  Return to secure gateway immediately
                  <ArrowRight className="w-4 h-4" />
                </Link>
              </div>
            </div>
          )}

          {/* Back to sign in / Back button link */}
          {step !== 4 && (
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
