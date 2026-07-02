"use client";

import { useState, useEffect } from 'react';
import Link from 'next/link';
import { useRouter } from 'next/navigation';
import { toast } from 'react-hot-toast';
import { 
  Mail, 
  ArrowLeft, 
  Lock, 
  ShieldCheck, 
  KeyRound, 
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
  const [step, setStep] = useState<1 | 2>(1); // 1: Input email, 2: Check email info
  const [identifier, setIdentifier] = useState(''); // email
  const [loading, setLoading] = useState(false);
  const [linkType, setLinkType] = useState<'reset' | 'login'>('reset');
  
  const getRedirectOrigin = () => {
    if (typeof window === 'undefined') return 'https://www.gorentls.com';
    const origin = window.location.origin;
    return origin.includes('gorentls.com') ? 'https://www.gorentls.com' : origin;
  };
  
  // Timer states for cooling down resend
  const [timer, setTimer] = useState(60); 
  const [timerActive, setTimerActive] = useState(false);

  // Dev bypass link states
  const [isDev, setIsDev] = useState(false);
  const [devBypassLink, setDevBypassLink] = useState<string | null>(null);

  // Check for environment and legacy recovery parameters on mount
  useEffect(() => {
    if (process.env.NODE_ENV !== 'production' || window.location.hostname === 'localhost' || window.location.hostname === '127.0.0.1') {
      setIsDev(true);
    }

    const checkRedirect = () => {
      if (typeof window === 'undefined') return;
      const searchParams = new URLSearchParams(window.location.search);
      const typeParam = searchParams.get('type');
      if (typeParam === 'reset') {
        router.replace('/reset-password');
      }
    };
    checkRedirect();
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
    try {
      const redirectTo = `${getRedirectOrigin()}/auth/callback?next=${encodeURIComponent('/reset-password')}`;
      const { error } = await supabase.auth.resetPasswordForEmail(identifier.trim(), {
        redirectTo: redirectTo
      });

      if (error) {
        throw error;
      }

      toast.success('If an account exists with that email, a password reset link has been sent.');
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
    try {
      const redirectTo = `${getRedirectOrigin()}/auth/callback`;
      const { error } = await supabase.auth.signInWithOtp({
        email: identifier.trim(),
        options: {
          emailRedirectTo: redirectTo
        }
      });

      if (error) {
        throw error;
      }

      toast.success('If an account exists with that email, a login link has been sent.');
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
      if (linkType === 'reset') {
        const redirectTo = `${getRedirectOrigin()}/auth/callback?next=${encodeURIComponent('/reset-password')}`;
        const { error } = await supabase.auth.resetPasswordForEmail(identifier.trim(), {
          redirectTo: redirectTo
        });
        if (error) throw error;
      } else {
        const redirectTo = `${getRedirectOrigin()}/auth/callback`;
        const { error } = await supabase.auth.signInWithOtp({
          email: identifier.trim(),
          options: {
            emailRedirectTo: redirectTo
          }
        });
        if (error) throw error;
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

  // Dev-Only Bypass Link Generator Handler
  const handleDevBypassLink = async (type: 'reset' | 'login') => {
    if (!identifier.trim()) {
      toast.error('Please enter an email address first');
      return;
    }
    
    setLoading(true);
    setDevBypassLink(null);
    try {
      const serverRes = await generateRecoveryLinkAction(identifier.trim(), type);
      if (serverRes.success) {
        if ('link' in serverRes && serverRes.link) {
          setDevBypassLink(serverRes.link as string);
          toast.success('Direct bypass link generated!');
        } else {
          toast.success(serverRes.message || 'Link sent to email successfully!');
        }
      } else {
        toast.error('Failed to generate link.');
      }
    } catch (error: unknown) {
      const err = error as Error;
      toast.error(err.message || 'Error generating bypass link');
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
      
      {/* ── LEFT PANEL — Branding ────────────────────────────────────── */}
      <div className="hidden lg:flex lg:w-[52%] bg-brand-primary relative overflow-hidden flex-col justify-between p-14">
        {/* Ambient background glow */}
        <div className="absolute -top-32 -left-32 w-[500px] h-[500px] bg-white/5 rounded-full blur-3xl animate-pulse" />
        <div className="absolute -bottom-40 -right-20 w-[400px] h-[400px] bg-white/8 rounded-full blur-3xl" />

        {/* Logo */}
        <Link href="/" className="flex items-center gap-3 z-10">
          <div className="w-10 h-10 bg-white/20 rounded-2xl flex items-center justify-center transition-transform hover:scale-105">
            <LogoMark size={24} className="brightness-0 invert" />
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

      {/* ── RIGHT PANEL — Form page ─────────────────────────────────── */}
      <div className="w-full lg:w-[48%] flex flex-col justify-center px-8 sm:px-14 xl:px-20 bg-surface-base min-h-screen relative">
        
        {/* Decorative backdrop light */}
        <div className="absolute top-1/4 right-1/4 w-72 h-72 bg-brand-primary/5 rounded-full blur-3xl pointer-events-none" />

        {/* Mobile branding */}
        <Link href="/" className="flex items-center gap-2.5 mb-10 lg:hidden">
          <LogoMark size={32} />
          <span className="text-xl font-bold text-text-primary">GoRentls</span>
        </Link>

        <div className="max-w-md w-full relative z-10 transition-all duration-500 ease-in-out">
          
          {/* STEP 1: Find Account / Request Links */}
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
                  {loading && linkType === 'reset' && !devBypassLink ? (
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
                  {loading && linkType === 'login' && !devBypassLink ? (
                    <div className="w-5 h-5 rounded-full border-2 border-brand-primary/40 border-t-brand-primary animate-spin" />
                  ) : (
                    <>
                      <span>Send Instant Login Link</span>
                      <Sparkles className="w-4 h-4 text-brand-primary" />
                    </>
                  )}
                </button>
              </form>

              {/* Dev-Only Bypass Tool Card */}
              {isDev && (
                <div className="mt-6 p-5 bg-amber-500/5 border border-amber-500/20 rounded-2xl space-y-3">
                  <div className="flex items-center gap-2 text-amber-500 font-bold text-xs uppercase tracking-wider">
                    <Sparkles className="w-4 h-4 text-amber-500" />
                    <span>Dev Mode: Direct Link Generator</span>
                  </div>
                  <p className="text-[11px] text-text-secondary leading-relaxed">
                    Since email delivery (SMTP) is unconfigured or slow in dev, you can generate a direct bypass link using the service role client.
                  </p>
                  <div className="flex gap-2">
                    <button
                      type="button"
                      onClick={() => handleDevBypassLink('reset')}
                      disabled={loading}
                      className="flex-1 h-9 bg-amber-500 hover:bg-amber-600 text-white text-xs font-bold rounded-xl transition-all active:scale-95 disabled:opacity-50"
                    >
                      Direct Reset Link
                    </button>
                    <button
                      type="button"
                      onClick={() => handleDevBypassLink('login')}
                      disabled={loading}
                      className="flex-1 h-9 bg-surface-subtle hover:bg-surface-raised border border-amber-500/20 text-amber-500 text-xs font-bold rounded-xl transition-all active:scale-95 disabled:opacity-50"
                    >
                      Direct Magic Link
                    </button>
                  </div>
                  {devBypassLink && (
                    <div className="p-3 bg-surface-base border border-border-subtle rounded-xl space-y-2 mt-2 animate-in fade-in slide-in-from-top-1 duration-200">
                      <p className="text-[10px] font-bold text-emerald-500 uppercase tracking-wider">Generated Bypass Link:</p>
                      <a
                        href={devBypassLink}
                        className="block text-xs font-semibold text-brand-primary hover:underline break-all"
                      >
                        {devBypassLink}
                      </a>
                      <button
                        type="button"
                        onClick={() => {
                          navigator.clipboard.writeText(devBypassLink);
                          toast.success('Bypass link copied to clipboard!');
                        }}
                        className="text-[10px] font-bold text-text-secondary hover:text-brand-primary"
                      >
                        Copy to clipboard
                      </button>
                    </div>
                  )}
                </div>
              )}
            </div>
          )}

          {/* STEP 2: Check Email Screen */}
          {step === 2 && (
            <div className="animate-in fade-in slide-in-from-right duration-300">
              <div className="w-16 h-16 bg-brand-selected border border-brand-selected-border rounded-2xl flex items-center justify-center mb-8">
                <Mail className="w-8 h-8 text-brand-primary" strokeWidth={1.5} />
              </div>

              <div className="mb-8">
                <h1 className="text-3xl font-bold text-text-primary mb-2 tracking-tight">Check your email</h1>
                <p className="text-text-secondary leading-relaxed">
                  If an account exists with that email, a secure {linkType === 'reset' ? 'password reset' : 'login'} link has been sent to{' '}
                  <span className="font-semibold text-text-primary">{maskIdentifier(identifier)}</span>.
                </p>

                <div className="text-xs text-brand-primary mt-6 font-medium bg-brand-selected border border-brand-selected-border rounded-2xl p-4 leading-relaxed">
                  {linkType === 'reset' 
                    ? '💡 Clicking the reset link will securely redirect you to the new password creation vault.'
                    : '💡 Clicking the login link will sign you in instantly and direct you to your dashboard.'}
                </div>

                <div className="text-xs text-amber-600 dark:text-amber-500 mt-4 font-medium bg-amber-500/5 border border-amber-500/20 rounded-2xl p-4 leading-relaxed space-y-1">
                  <div className="font-bold flex items-center gap-1.5">
                    <span>⚠️ Email not showing up?</span>
                  </div>
                  <p className="text-text-secondary">
                    Standard automated links can be slow or directed to your <strong>Spam or Junk folder</strong> by Google/Yahoo mail services. Please check there, wait up to 2 minutes, or try the <strong>Instant Login Link</strong> alternative if delivery remains delayed.
                  </p>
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
                  onClick={() => { setStep(1); setTimerActive(false); setDevBypassLink(null); }}
                  className="w-full h-12 bg-surface-subtle hover:bg-surface-raised border border-border-subtle text-text-primary rounded-2xl text-sm font-bold transition-all text-center flex items-center justify-center"
                >
                  Change email address
                </button>
              </div>
            </div>
          )}

          {/* Back button */}
          <div className="mt-10 pt-8" style={{ borderTop: '1px solid var(--border-subtle)' }}>
            <Link
              href="/login"
              className="inline-flex items-center gap-2 text-sm font-semibold text-text-secondary hover:text-brand-primary transition-colors"
            >
              <ArrowLeft className="w-4 h-4" />
              Back to sign in
            </Link>
          </div>
        </div>
      </div>
    </div>
  );
}
