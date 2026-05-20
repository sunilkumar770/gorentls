"use client"

import { useState, useEffect } from "react"
import { useRouter, useSearchParams } from "next/navigation"
import Link from "next/link"
import { LogIn, Mail, Lock, AlertCircle, ArrowRight } from "lucide-react"
import { useAuth } from "@/hooks/useAuth"
import { Button } from "@/components/ui/Button"
import { Input } from "@/components/ui/Input"
import { Alert } from "@/components/ui/Alert"
import { signIn, buildProfile } from "@/services/auth"
import GoogleAuthButton from "@/components/auth/GoogleAuthButton"

export default function LoginPage() {
  const router = useRouter()
  const params = useSearchParams()
  const { login, user, isLoading: authLoading } = useAuth()
  
  const [email, setEmail] = useState("")
  const [password, setPassword] = useState("")
  const [isLoading, setIsLoading] = useState(false)
  const [error, setError] = useState("")

  // Show error passed from OAuth callback
  const oauthError = params.get('error')

  // If already logged in, redirect away from login page
  useEffect(() => {
    if (!authLoading && user) {
      const redirectPath = params.get('redirect') || params.get('from') || (user.role === 'OWNER' ? '/owner' : '/dashboard')
      router.replace(redirectPath)
    }
  }, [user, authLoading, router, params])

  const handleSubmit = async (e: React.FormEvent) => {
    if (e) e.preventDefault()
    setError("")
    setIsLoading(true)

    try {
      const { data, error: apiError } = await signIn(email, password)
      
      if (apiError) {
        setError(apiError)
        return
      }

      if (data) {
        const profile = buildProfile(data);
        login(data.accessToken, profile);
        
        const redirectPath = params.get('from') || (profile.role === 'OWNER' ? '/owner' : '/dashboard')
        router.push(redirectPath)
      }
    } catch (err: unknown) {
      setError("An unexpected error occurred. Please try again.")
    } finally {
      setIsLoading(false)
    }
  }

  return (
    <div className="min-h-[calc(100vh-4rem)] flex items-center justify-center p-4 bg-surface-base">
      <div className="w-full max-w-md">
        {/* Card */}
        <div className="bg-surface-elevated p-8 rounded-3xl shadow-xl border border-border-subtle relative overflow-hidden">
          {/* Header */}
          <div className="relative z-10 mb-8 text-center">
            <div className="inline-flex items-center justify-center w-16 h-16 rounded-2xl bg-brand-selected text-brand-primary mb-4">
              <LogIn size={32} />
            </div>
            <h1 className="text-3xl font-bold text-text-primary">Welcome Back</h1>
            <p className="text-text-secondary mt-2">Enter your credentials to access your account</p>
          </div>

          {/* Show OAuth error if any */}
          {oauthError && (
            <Alert variant="error" className="rounded-2xl mb-5">
              <AlertCircle size={16} className="inline mr-2" />
              Google sign-in failed. Please try again or use email.
            </Alert>
          )}

          {/* Google Sign In */}
          <div className="mb-6">
            <GoogleAuthButton label="Continue with Google" />
          </div>

          {/* Divider */}
          <div className="relative flex items-center mb-6">
            <div className="flex-grow border-t border-border-subtle" />
            <span className="mx-4 text-xs font-semibold text-text-tertiary uppercase tracking-wider whitespace-nowrap">
              or sign in with email
            </span>
            <div className="flex-grow border-t border-border-subtle" />
          </div>

          <form onSubmit={handleSubmit} className="space-y-5 relative z-10">
            {error && (
              <Alert variant="error" className="rounded-2xl">
                {error}
              </Alert>
            )}

            <div className="space-y-2">
              <label className="text-sm font-semibold text-text-secondary ml-1">Email Address</label>
              <Input
                type="email"
                placeholder="name@example.com"
                value={email}
                onChange={(e) => setEmail(e.target.value)}
                required
                leftIcon={<Mail size={18} />}
                className="h-12 rounded-xl border-border-default focus:border-brand-primary"
              />
            </div>

            <div className="space-y-2">
              <div className="flex justify-between items-center ml-1">
                <label className="text-sm font-semibold text-text-secondary">Password</label>
                <Link 
                  href="/forgot-password" 
                  className="text-xs font-medium text-brand-primary hover:text-brand-hover transition-colors"
                >
                  Forgot Password?
                </Link>
              </div>
              <Input
                type="password"
                placeholder="••••••••"
                value={password}
                onChange={(e) => setPassword(e.target.value)}
                required
                leftIcon={<Lock size={18} />}
                className="h-12 rounded-xl border-border-default focus:border-brand-primary"
              />
            </div>

            <Button
              type="submit"
              loading={isLoading}
              fullWidth
              size="lg"
              className="h-14 rounded-2xl shadow-lg shadow-brand-primary/20"
            >
              Sign In
            </Button>
          </form>

          <div className="mt-8 pt-4 border-t border-border-subtle text-center relative z-10">
            <p className="text-sm text-text-secondary">
              Don&apos;t have an account?{" "}
              <Link 
                href="/signup" 
                className="font-semibold text-brand-primary hover:text-brand-hover transition-colors inline-flex items-center gap-1"
              >
                Create one now <ArrowRight size={14} />
              </Link>
            </p>
          </div>
        </div>
      </div>
    </div>
  )
}
