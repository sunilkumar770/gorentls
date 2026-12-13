"use client"

import { useState, useEffect, useRef, Suspense } from "react"
import { useRouter, useSearchParams } from "next/navigation"
import Link from "next/link"
import Image from "next/image"
import { Mail, Lock, AlertCircle, ArrowRight, Key, ShieldCheck } from "lucide-react"
import { useAuth } from "@/hooks/useAuth"
import { Alert } from "@/components/ui/Alert"
import { buildProfile, clearToken } from "@/services/auth"
import { getToken, deleteTokenCookie } from "@/lib/cookies"
import { safeStorage } from "@/lib/safeStorage"
import { supabase } from "@/lib/supabase"
import GoogleAuthButton from "@/components/auth/GoogleAuthButton"
import { LogoMark } from "@/components/ui/Logo"
import { Turnstile } from "@/components/ui/Turnstile"
import { signInAction } from "@/app/actions/auth"

function isSafeRelativePath(path: string | null): path is string {
  if (!path) return false
  const trimmed = path.trim()
  if (!trimmed.startsWith('/') || trimmed.startsWith('//') || trimmed.startsWith('/\\')) {
    return false
  }
  try {
    return new URL(trimmed, 'http://localhost').origin === 'http://localhost'
  } catch {
    return false
  }
}

function resolveRedirectDestination(
  redirectParam: string | null,
  fromParam: string | null,
  role?: string
): string {
  const rawRole = (role || '').replace(/^ROLE_/, '').toUpperCase()
  const defaultDest =
    rawRole === 'ADMIN' || rawRole === 'SUPER_ADMIN'
      ? '/admin'
      : rawRole === 'OWNER'
        ? '/owner'
        : '/dashboard'

  const safeCandidate = [redirectParam, fromParam].find(isSafeRelativePath)
  return safeCandidate ? safeCandidate.trim() : defaultDest
}

function LoginForm() {
  const router = useRouter()
  const params = useSearchParams()
  const { login, user, isLoading: authLoading } = useAuth()
  const clearHandledRef = useRef(false)
  const isMountedRef = useRef(true)
  const userRef = useRef(user)

  useEffect(() => {
    userRef.current = user
  }, [user])

  useEffect(() => {
    isMountedRef.current = true
    return () => {
      isMountedRef.current = false
    }
  }, [])

  const [email, setEmail] = useState(params.get('email') ?? "")
  const [password, setPassword] = useState("")
  const [isLoading, setIsLoading] = useState(false)
  const [error, setError] = useState("")
  const [showPassword, setShowPassword] = useState(false)
  const [redirecting, setRedirecting] = useState(false)
  const [turnstileToken, setTurnstileToken] = useState("")

  const oauthError = params.get('error')
  const oauthErrorMessage = params.get('message') || "Google sign-in failed. Please try again or use email."

  const paramsString = params.toString()

  useEffect(() => {
    const currentParams = new URLSearchParams(paramsString)
    const hasClear = currentParams.get('clear') === 'true'
    if (!hasClear) {
      clearHandledRef.current = false
      return
    }

    if (clearHandledRef.current) return
    clearHandledRef.current = true

    async function handleClearRedirect() {
      const cookieToken = getToken()
      const hasStoredUser = Boolean(safeStorage.getItem('gorentals_user'))
      const hasLegacyCookie =
        typeof document !== 'undefined' &&
        /(?:^|;\s*)token=[^;]+/.test(document.cookie)

      let hasSupabaseSession = false
      try {
        const { data: { session } } = await supabase.auth.getSession()
        hasSupabaseSession = Boolean(session)
      } catch {
        hasSupabaseSession = false
      }

      if (cookieToken || hasStoredUser || hasLegacyCookie || hasSupabaseSession || Boolean(userRef.current)) {
        console.log('[LoginForm] Auth redirect loop break initiated: clearing stale tokens and session')
        if (cookieToken) {
          deleteTokenCookie()
        }
        safeStorage.removeItem('gorentals_user')

        await Promise.resolve(clearToken()).catch((err) => {
          console.warn('[LoginForm] clearToken error:', err)
        })

        if (hasSupabaseSession) {
          await Promise.resolve(supabase.auth.signOut()).catch((err) => {
            console.warn('[LoginForm] Supabase signOut error:', err)
          })
        }
      }

      if (!isMountedRef.current) return

      // Remove the clear parameter from url
      currentParams.delete('clear')
      const search = currentParams.toString()
      const query = search ? `?${search}` : ''
      router.replace(`/login${query}`)
    }

    void handleClearRedirect()
  }, [paramsString, router])

  useEffect(() => {
    if (!authLoading && user && params.get('clear') !== 'true') {
      setRedirecting(true)
      const redirectPath = resolveRedirectDestination(
        params.get('redirect'),
        params.get('from'),
        user.role || user.userType
      )
      router.replace(redirectPath)
    }
  }, [user, authLoading, router, params])

  const handleSubmit = async (e: React.FormEvent) => {
    if (e) e.preventDefault()
    setError("")
    setIsLoading(true)

    // Turnstile Verification Check (Phase 5)
    if (!turnstileToken && process.env.NEXT_PUBLIC_TURNSTILE_SITE_KEY) {
      setError("Please complete the security check.")
      setIsLoading(false)
      return;
    }

    try {
      const result = await signInAction(email, password, turnstileToken);

      if (result?.error) {
        setError(result.error);
        return;
      }

      if (result?.data) {
        const profile = buildProfile(result.data);
        login(result.data.accessToken, profile, result.data.refreshToken);

        const redirectPath = resolveRedirectDestination(
          params.get('redirect'),
          params.get('from'),
          profile.role || profile.userType
        );
        router.push(redirectPath);
        router.refresh();
      }
    } catch {
      setError("An unexpected error occurred. Please try again.");
    } finally {
      setIsLoading(false);
    }
  }

  return (
    <>
    {/* Show spinner while auth state is resolving or redirecting */}
    {(authLoading || redirecting) ? (
      <div className="min-h-dvh bg-[#f8f9ff] flex items-center justify-center">
        <div className="flex flex-col items-center gap-4">
          <div className="w-10 h-10 rounded-full border-4 border-[#e5eeff] border-t-[#4f46e5] animate-spin" />
          <p className="text-sm text-[#464555] font-medium">
            {redirecting ? 'Redirecting to dashboard...' : 'Loading...'}
          </p>
        </div>
      </div>
    ) : (
    <div className="min-h-dvh flex bg-[#f8f9ff]">
      {/* Left Panel — Cinematic (desktop only) */}
      <div className="hidden lg:flex lg:flex-1 relative bg-[#1E293B] overflow-hidden group">
        <div className="absolute inset-0 bg-gradient-to-r from-[#1E293B]/80 to-transparent z-10 pointer-events-none" />
        <Image
          src="/assets/images/hero/car.jpg"
          alt="Verified GoRentls rental vehicles"
          fill
          priority
          sizes="(max-width: 1024px) 0px, 50vw"
          className="object-cover object-center transition-transform duration-[20s] ease-out group-hover:scale-105"
        />
        <div className="relative z-20 flex flex-col justify-between p-12 lg:p-16 w-full max-w-2xl text-white">
          <Link href="/" className="inline-flex items-center gap-2.5 self-start">
            <LogoMark size={32} />
            <span className="font-display text-xl font-bold tracking-tight text-white">
              GoRentls
            </span>
          </Link>
          <div>
            <div className="inline-flex items-center gap-2 px-3 py-1.5 rounded-full bg-white/10 backdrop-blur-md border border-white/20 mb-4 self-start">
              <ShieldCheck className="w-4 h-4 text-[#F59E0B]" />
              <span className="text-xs font-medium text-white">KYC-Verified Platform</span>
            </div>
            <h2 className="text-5xl font-bold text-white mb-4 leading-tight tracking-tight">
              Access the<br />extraordinary.
            </h2>
            <p className="text-lg text-white/80 max-w-md leading-relaxed">
              Join a curated network of verified travel agencies, fleet operators, and travelers across India.
            </p>
          </div>
        </div>
      </div>

      {/* Right Panel — Login Form */}
      <div className="flex-1 md:flex-none md:w-[520px] bg-[#f8f9ff] flex flex-col justify-center px-6 py-8 md:px-16 relative z-20 shadow-[-20px_0_40px_rgba(0,0,0,0.05)]">
        <div className="w-full max-w-sm mx-auto">
          <div className="mb-10">
            <div className="flex items-center gap-2 mb-2">
              <LogoMark size={36} />
              <h1 className="text-2xl font-bold text-[#0b1c30] tracking-tight">Sign in to GoRentls</h1>
            </div>
            <p className="text-sm text-[#464555] flex items-center gap-1.5 mt-1">
              <Lock className="w-4 h-4" />
              Secure sign-in — KYC-verified travel marketplace
            </p>
          </div>

          {/* Password Reset Success Banner */}
          {params.get('reset') === 'success' && (
            <Alert variant="success" className="rounded-2xl mb-5 text-sm leading-relaxed">
              Password updated successfully. Please sign in with your new password.
            </Alert>
          )}

          {/* OAuth Error */}
          {oauthError && (
            <Alert variant="error" className="rounded-2xl mb-5 text-sm leading-relaxed">
              <AlertCircle size={16} className="inline mr-2 shrink-0" />
              {oauthErrorMessage}
            </Alert>
          )}

          {/* Google Sign In */}
          <div className="mb-4">
            <GoogleAuthButton label="Continue with Google" role={params.get('role') || undefined} />
          </div>

          {/* Divider */}
          <div className="relative flex items-center py-4 mb-4">
            <div className="flex-grow border-t border-[#E2E8F0]" />
            <span className="flex-shrink-0 mx-4 text-xs font-semibold text-[#464555] uppercase tracking-wider">
              or email
            </span>
            <div className="flex-grow border-t border-[#E2E8F0]" />
          </div>

          {/* Login Form */}
          <form onSubmit={handleSubmit} className="space-y-4">
            {error && (
              <Alert variant="error" className="rounded-2xl">
                {error}
              </Alert>
            )}

            {/* Email Field */}
            <div>
              <label className="block text-sm font-medium text-[#0b1c30] mb-1.5" htmlFor="email">
                Email Address
              </label>
              <div className="relative">
                <Mail className="absolute left-3 top-1/2 -translate-y-1/2 w-5 h-5 text-[#777587]" />
                <input
                  id="email"
                  type="email"
                  placeholder="name@example.com"
                  value={email}
                  onChange={(e) => setEmail(e.target.value)}
                  required
                  className="w-full bg-white border border-[#E2E8F0] rounded-lg pl-10 pr-4 py-3 text-sm text-[#0b1c30] placeholder:text-[#777587] focus:outline-none focus:border-[#4f46e5] focus:ring-2 focus:ring-[#4f46e5]/10 transition-all"
                />
              </div>
            </div>

            {/* Password Field */}
            <div>
              <div className="flex items-center justify-between mb-1.5">
                <label className="block text-sm font-medium text-[#0b1c30]" htmlFor="password">
                  Password
                </label>
                <Link
                  href="/forgot-password"
                  className="text-xs font-medium text-[#3525cd] hover:text-[#4f46e5] transition-colors"
                >
                  Forgot?
                </Link>
              </div>
              <div className="relative">
                <Lock className="absolute left-3 top-1/2 -translate-y-1/2 w-5 h-5 text-[#777587]" />
                <input
                  id="password"
                  type={showPassword ? "text" : "password"}
                  placeholder="••••••••"
                  value={password}
                  onChange={(e) => setPassword(e.target.value)}
                  required
                  className="w-full bg-white border border-[#E2E8F0] rounded-lg pl-10 pr-12 py-3 text-sm text-[#0b1c30] placeholder:text-[#777587] focus:outline-none focus:border-[#4f46e5] focus:ring-2 focus:ring-[#4f46e5]/10 transition-all"
                />
                <button
                  type="button"
                  onClick={() => setShowPassword(!showPassword)}
                  className="absolute right-3 top-1/2 -translate-y-1/2 text-[#777587] hover:text-[#464555] transition-colors"
                >
                  {showPassword ? (
                    <svg className="w-5 h-5" fill="none" viewBox="0 0 24 24" stroke="currentColor"><path strokeLinecap="round" strokeLinejoin="round" strokeWidth={2} d="M13.875 18.825A10.05 10.05 0 0112 19c-4.478 0-8.268-2.943-9.543-7a9.97 9.97 0 011.563-3.029m5.858.908a3 3 0 114.243 4.243M9.878 9.878l4.242 4.242M9.88 9.88l-3.29-3.29m7.532 7.532l3.29 3.29M3 3l3.59 3.59m0 0A9.953 9.953 0 0112 5c4.478 0 8.268 2.943 9.543 7a10.025 10.025 0 01-4.132 5.411m0 0L21 21" /></svg>
                  ) : (
                    <svg className="w-5 h-5" fill="none" viewBox="0 0 24 24" stroke="currentColor"><path strokeLinecap="round" strokeLinejoin="round" strokeWidth={2} d="M15 12a3 3 0 11-6 0 3 3 0 016 0z" /><path strokeLinecap="round" strokeLinejoin="round" strokeWidth={2} d="M2.458 12C3.732 7.943 7.523 5 12 5c4.478 0 8.268 2.943 9.542 7-1.274 4.057-5.064 7-9.542 7-4.477 0-8.268-2.943-9.542-7z" /></svg>
                  )}
                </button>
              </div>
            </div>

            {/* Turnstile Verification Widget */}
            <Turnstile onVerify={setTurnstileToken} />

            {/* Submit */}
            <div className="pt-2">
              <button
                type="submit"
                disabled={isLoading}
                className="w-full bg-[#3525cd] text-white font-medium text-sm py-4 rounded-full hover:bg-[#4f46e5] transition-all duration-200 active:scale-[0.98] shadow-sm flex justify-center items-center gap-2 disabled:opacity-70 disabled:cursor-not-allowed"
              >
                {isLoading ? (
                  <svg className="animate-spin w-5 h-5" viewBox="0 0 24 24" fill="none"><circle className="opacity-25" cx="12" cy="12" r="10" stroke="currentColor" strokeWidth="4" /><path className="opacity-75" fill="currentColor" d="M4 12a8 8 0 018-8V0C5.373 0 0 5.373 0 12h4z" /></svg>
                ) : (
                  <>Sign In <ArrowRight className="w-4 h-4" /></>
                )}
              </button>
            </div>
          </form>

          {/* Sign Up Link */}
          <p className="mt-8 text-center text-sm text-[#464555]">
            Don&apos;t have an account?{" "}
            <Link
              href="/signup"
              className="font-semibold text-[#3525cd] hover:text-[#4f46e5] transition-colors inline-flex items-center gap-1"
            >
              Create one now <ArrowRight className="w-3.5 h-3.5" />
            </Link>
          </p>
        </div>
      </div>
    </div>
    )}
    </>
  )
}

export default function LoginPage() {
  return (
    <Suspense fallback={
      <div className="min-h-dvh bg-[#f8f9ff] flex items-center justify-center">
        <div className="w-10 h-10 rounded-full border-4 border-[#e5eeff] border-t-[#4f46e5] animate-spin" />
      </div>
    }>
      <LoginForm />
    </Suspense>
  )
}
