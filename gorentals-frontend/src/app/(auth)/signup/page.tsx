'use client'
import { useState, useEffect } from 'react'
import Link from 'next/link'
import { useRouter } from 'next/navigation'
import { useAuth } from '@/hooks/useAuth'
import { Alert } from '@/components/ui/Alert'
import { buildProfile, signUp } from '@/services/auth'
import GoogleAuthButton from '@/components/auth/GoogleAuthButton'
import { LogoMark } from '@/components/ui/Logo'
import { User, Mail, Phone, Lock, ArrowRight, Star } from 'lucide-react'
import { Turnstile } from '@/components/ui/Turnstile'

export default function SignupPage() {
  const [formData, setFormData] = useState({
    fullName: '',
    email: '',
    phone: '',
    password: '',
    userType: 'RENTER' as 'RENTER' | 'OWNER'
  })
  const [error, setError] = useState<string | null>(null)
  const [emailExists, setEmailExists] = useState(false)
  const [emailCheckLoading, setEmailCheckLoading] = useState(false)
  const [successMessage, setSuccessMessage] = useState<string | null>(null)
  const [isLoading, setIsLoading] = useState(false)
  const [redirecting, setRedirecting] = useState(false)
  const [turnstileToken, setTurnstileToken] = useState("")
  const router = useRouter()
  const { login, user, isLoading: authLoading } = useAuth()

  // Redirect already-authenticated users away from signup
  useEffect(() => {
    if (!authLoading && user) {
      setRedirecting(true)
      router.replace(user.role === 'OWNER' ? '/owner' : '/dashboard')
    }
  }, [user, authLoading, router])

  // Check if email already exists when user leaves the email field
  const handleEmailBlur = async () => {
    const email = formData.email.trim()
    if (!email || !/^[^@\s]+@[^@\s]+\.[^@\s]+$/.test(email)) return
    setEmailCheckLoading(true)
    setEmailExists(false)
    try {
      // Attempt a password reset — Supabase always returns 200 for existing
      // emails but we can use the signUp identities trick instead:
      // We check the public users table for the email (anon-safe if RLS allows SELECT on email)
      const { supabase } = await import('@/lib/supabase')
      const { data } = await supabase
        .from('users')
        .select('id')
        .eq('email', email)
        .maybeSingle()
      if (data) {
        setEmailExists(true)
        setError(null)
      }
    } catch {
      // silently ignore — server will catch duplicate on submit
    } finally {
      setEmailCheckLoading(false)
    }
  }

  const handleSubmit = async (e: React.FormEvent) => {
    e.preventDefault()
    setError(null)
    setSuccessMessage(null)
    setIsLoading(true)

    // Turnstile Verification Check (Phase 5)
    if (!turnstileToken && process.env.NEXT_PUBLIC_TURNSTILE_SITE_KEY) {
      setError("Please complete the security check.")
      setIsLoading(false)
      return;
    }

    if (turnstileToken) {
      try {
        const verifyRes = await fetch('/api/auth/verify-turnstile', {
          method: 'POST',
          headers: { 'Content-Type': 'application/json' },
          body: JSON.stringify({ token: turnstileToken }),
        });
        if (!verifyRes.ok) {
          setError("Security check failed. Please refresh and try again.")
          setIsLoading(false)
          return;
        }
      } catch (err) {
        setError("Security verification service unavailable.")
        setIsLoading(false)
        return;
      }
    }

    try {
      const { data, error: apiError } = await signUp(
        formData.email,
        formData.password,
        formData.fullName,
        formData.phone,
        formData.userType
      )

      if (apiError) {
        // Distinguish duplicate-account error from email-verification message
        if (apiError.includes('already exists')) {
          setEmailExists(true)
          setError(null)
        } else if (apiError.includes('Account created') || apiError.includes('check your email')) {
          setSuccessMessage(apiError)
          setError(null)
        } else {
          setError(apiError)
        }
        return
      }

      if (data) {
        const profile = buildProfile(data)
        login(data.accessToken, profile)
        router.push(formData.userType === 'OWNER' ? '/owner' : '/dashboard')
        router.refresh()
      }
    } catch (err: unknown) {
      const anyErr = err as { response?: { data?: { message?: string; errors?: Record<string, string> } }; message?: string }
      const backendError = anyErr.response?.data
      if (backendError?.errors) {
        const messages = Object.values(backendError.errors).join('. ')
        setError(messages || backendError.message || 'Validation failed')
      } else {
        setError(backendError?.message || anyErr.message || 'Connection error. Please try again.')
      }
    } finally {
      setIsLoading(false)
    }
  }

  // Show spinner while auth state is resolving or redirecting
  if (authLoading || redirecting) {
    return (
      <div className="min-h-screen bg-[#f8f9ff] flex items-center justify-center">
        <div className="flex flex-col items-center gap-4">
          <div className="w-10 h-10 rounded-full border-4 border-[#e5eeff] border-t-[#4f46e5] animate-spin" />
          <p className="text-sm text-[#464555] font-medium">
            {redirecting ? 'Redirecting to dashboard...' : 'Loading...'}
          </p>
        </div>
      </div>
    )
  }

  return (
    <div className="min-h-screen flex bg-[#f8f9ff]">
      {/* Left Panel — Cinematic (desktop only) */}
      <div className="hidden md:flex md:flex-1 relative bg-[#213145] overflow-hidden group">
        <div className="absolute inset-0 bg-gradient-to-br from-[#4f46e5]/30 via-[#213145] to-[#213145] z-10 pointer-events-none" />
        {/* Decorative circles */}
        <div className="absolute top-1/4 right-1/4 w-96 h-96 bg-[#4f46e5]/20 rounded-full blur-3xl" />
        <div className="absolute bottom-1/4 left-1/4 w-64 h-64 bg-[#F59E0B]/10 rounded-full blur-2xl" />

        <div className="relative z-20 flex flex-col justify-end p-16 w-full">
          {/* Stats cards */}
          <div className="grid grid-cols-2 gap-3 mb-8 max-w-sm">
            <div className="bg-white/10 backdrop-blur-md border border-white/20 rounded-2xl p-4 text-white">
              <div className="text-2xl font-bold mb-1">₹15K+</div>
              <div className="text-xs text-white/70">avg monthly earnings</div>
            </div>
            <div className="bg-white/10 backdrop-blur-md border border-white/20 rounded-2xl p-4 text-white">
              <div className="text-2xl font-bold mb-1">2,400+</div>
              <div className="text-xs text-white/70">verified owners</div>
            </div>
          </div>
          <div className="inline-flex items-center gap-2 px-3 py-1.5 rounded-full bg-[#F59E0B]/20 border border-[#F59E0B]/30 mb-4 self-start">
            <Star className="w-4 h-4 text-[#F59E0B]" fill="currentColor" />
            <span className="text-xs font-medium text-white">Hyderabad&apos;s #1 Rental Marketplace</span>
          </div>
          <h2 className="text-4xl font-bold text-white mb-3 leading-tight tracking-tight">
            Join the elite<br />community.
          </h2>
          <p className="text-base text-white/70 max-w-sm leading-relaxed">
            Verified owners. Escrow-protected payments. KYC-secured platform. India&apos;s most trusted peer-to-peer rental network.
          </p>
        </div>
      </div>

      {/* Right Panel — Signup Form */}
      <div className="flex-1 md:flex-none md:w-[520px] bg-[#f8f9ff] flex flex-col justify-center px-6 py-10 md:px-16 relative shadow-[-20px_0_40px_rgba(0,0,0,0.05)]">
        <div className="w-full max-w-sm mx-auto">
          {/* Logo */}
          <div className="mb-8">
            <div className="flex items-center gap-2 mb-1">
              <LogoMark size={36} />
              <span className="text-2xl font-bold text-[#0b1c30] tracking-tight">GoRentls</span>
            </div>
            <p className="text-sm text-[#464555] mt-1">Join Hyderabad&apos;s trusted rental community</p>
          </div>

          {/* Role Toggle */}
          <div className="flex p-1 bg-[#e5eeff] rounded-full mb-6 border border-[#E2E8F0]">
            {(['RENTER', 'OWNER'] as const).map((role) => (
              <button
                key={role}
                type="button"
                onClick={() => setFormData({ ...formData, userType: role })}
                className={`flex-1 py-2.5 text-sm font-semibold rounded-full transition-all duration-200 ${
                  formData.userType === role
                    ? 'bg-[#3525cd] text-white shadow-sm'
                    : 'text-[#464555] hover:text-[#0b1c30]'
                }`}
              >
                {role === 'RENTER' ? '🔑 I want to Rent' : '📦 I want to List'}
              </button>
            ))}
          </div>

          {/* Google Sign Up */}
          <div className="mb-4">
            <GoogleAuthButton label="Sign up with Google" />
          </div>

          {/* Divider */}
          <div className="relative flex items-center py-3 mb-4">
            <div className="flex-grow border-t border-[#E2E8F0]" />
            <span className="flex-shrink-0 mx-4 text-xs font-semibold text-[#464555] uppercase tracking-wider">
              or with email
            </span>
            <div className="flex-grow border-t border-[#E2E8F0]" />
          </div>

          {/* Form */}
          <form onSubmit={handleSubmit} className="space-y-3">
            {/* Full Name */}
            <div>
              <label className="block text-sm font-medium text-[#0b1c30] mb-1.5">Full Name</label>
              <div className="relative">
                <User className="absolute left-3 top-1/2 -translate-y-1/2 w-4 h-4 text-[#777587]" />
                <input
                  type="text"
                  required
                  value={formData.fullName}
                  onChange={e => setFormData({ ...formData, fullName: e.target.value })}
                  placeholder="Sunil Kumar"
                  className="w-full bg-white border border-[#E2E8F0] rounded-lg pl-9 pr-4 py-3 text-sm text-[#0b1c30] placeholder:text-[#777587] focus:outline-none focus:border-[#4f46e5] focus:ring-2 focus:ring-[#4f46e5]/10 transition-all"
                />
              </div>
            </div>

            {/* Email */}
            <div>
              <label className="block text-sm font-medium text-[#0b1c30] mb-1.5">Email</label>
              <div className="relative">
                <Mail className="absolute left-3 top-1/2 -translate-y-1/2 w-4 h-4 text-[#777587]" />
                <input
                  type="email"
                  required
                  value={formData.email}
                  onChange={e => {
                    setFormData({ ...formData, email: e.target.value })
                    setEmailExists(false)
                    setError(null)
                  }}
                  onBlur={handleEmailBlur}
                  placeholder="name@example.com"
                  className={`w-full bg-white border rounded-lg pl-9 pr-4 py-3 text-sm text-[#0b1c30] placeholder:text-[#777587] focus:outline-none focus:ring-2 transition-all ${
                    emailExists
                      ? 'border-red-400 focus:border-red-400 focus:ring-red-400/10'
                      : 'border-[#E2E8F0] focus:border-[#4f46e5] focus:ring-[#4f46e5]/10'
                  }`}
                />
              </div>
            </div>

            {/* Phone */}
            <div>
              <label className="block text-sm font-medium text-[#0b1c30] mb-1.5">Phone</label>
              <div className="relative">
                <Phone className="absolute left-3 top-1/2 -translate-y-1/2 w-4 h-4 text-[#777587]" />
                <input
                  type="tel"
                  required
                  value={formData.phone}
                  onChange={e => setFormData({ ...formData, phone: e.target.value })}
                  placeholder="+91 98765 43210"
                  className="w-full bg-white border border-[#E2E8F0] rounded-lg pl-9 pr-4 py-3 text-sm text-[#0b1c30] placeholder:text-[#777587] focus:outline-none focus:border-[#4f46e5] focus:ring-2 focus:ring-[#4f46e5]/10 transition-all"
                />
              </div>
            </div>

            {/* Password */}
            <div>
              <label className="block text-sm font-medium text-[#0b1c30] mb-1.5">Password</label>
              <div className="relative">
                <Lock className="absolute left-3 top-1/2 -translate-y-1/2 w-4 h-4 text-[#777587]" />
                <input
                  type="password"
                  required
                  minLength={8}
                  value={formData.password}
                  onChange={e => setFormData({ ...formData, password: e.target.value })}
                  placeholder="Min 8 chars, uppercase, number"
                  className="w-full bg-white border border-[#E2E8F0] rounded-lg pl-9 pr-4 py-3 text-sm text-[#0b1c30] placeholder:text-[#777587] focus:outline-none focus:border-[#4f46e5] focus:ring-2 focus:ring-[#4f46e5]/10 transition-all"
                />
              </div>
            </div>

            {/* Duplicate email banner */}
            {emailExists && (
              <div className="rounded-xl border-2 border-red-300 bg-red-50 p-4 flex flex-col gap-1">
                <p className="text-sm font-semibold text-red-700">⚠️ This email is already registered.</p>
                <p className="text-xs text-red-600">
                  An account with <strong>{formData.email}</strong> already exists.
                </p>
                <Link
                  href={`/login?email=${encodeURIComponent(formData.email)}`}
                  className="mt-1 inline-flex items-center gap-1 text-xs font-bold text-[#3525cd] hover:text-[#4f46e5] underline underline-offset-2"
                >
                  Sign in to your account →
                </Link>
              </div>
            )}

            {/* Generic error */}
            {error && !emailExists && (
              <Alert variant="error" className="rounded-xl">
                {error}
              </Alert>
            )}

            {/* Success / email-verification message */}
            {successMessage && (
              <Alert variant="success" className="rounded-xl">
                {successMessage}
              </Alert>
            )}

            {/* Turnstile Verification Widget */}
            <Turnstile onVerify={setTurnstileToken} />

            <div className="pt-2">
              <button
                type="submit"
                disabled={isLoading || emailExists || emailCheckLoading}
                className="w-full bg-[#3525cd] text-white font-medium text-sm py-4 rounded-full hover:bg-[#4f46e5] transition-all duration-200 active:scale-[0.98] shadow-sm flex justify-center items-center gap-2 disabled:opacity-50 disabled:cursor-not-allowed"
              >
                {isLoading ? (
                  <svg className="animate-spin w-5 h-5" viewBox="0 0 24 24" fill="none"><circle className="opacity-25" cx="12" cy="12" r="10" stroke="currentColor" strokeWidth="4" /><path className="opacity-75" fill="currentColor" d="M4 12a8 8 0 018-8V0C5.373 0 0 5.373 0 12h4z" /></svg>
                ) : (
                  <>Get Started <ArrowRight className="w-4 h-4" /></>
                )}
              </button>
            </div>
          </form>

          <p className="mt-4 text-center text-xs text-[#464555]">
            By joining, you agree to our{' '}
            <Link href="/terms" className="underline text-[#3525cd]">Terms</Link>
            {' '}and{' '}
            <Link href="/privacy" className="underline text-[#3525cd]">Privacy Policy</Link>.
          </p>

          <p className="mt-5 text-center text-sm text-[#464555]">
            Already have an account?{' '}
            <Link href="/login" className="font-semibold text-[#3525cd] hover:text-[#4f46e5] inline-flex items-center gap-1">
              Sign in <ArrowRight className="w-3.5 h-3.5" />
            </Link>
          </p>
        </div>
      </div>
    </div>
  )
}
