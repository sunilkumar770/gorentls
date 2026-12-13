"use client";

import { Suspense, useCallback, useState } from 'react';
import { useRouter, useSearchParams } from 'next/navigation';
import Link from 'next/link';
import { toast } from 'react-hot-toast';
import { adminSignIn, buildProfile } from '@/services/auth';
import { useAuth } from '@/hooks/useAuth';
import { Button } from '@/components/ui/Button';
import { Input } from '@/components/ui/Input';
import { Turnstile } from '@/components/ui/Turnstile';
import { Lock, Mail, ShieldAlert } from 'lucide-react';
import { LogoMark } from '@/components/ui/Logo';

function AdminLoginForm() {
  const [email, setEmail] = useState('');
  const [password, setPassword] = useState('');
  const [turnstileToken, setTurnstileToken] = useState('');
  const [turnstileKey, setTurnstileKey] = useState(0);
  const [loading, setLoading] = useState(false);

  const router = useRouter();
  const searchParams = useSearchParams();
  const { login } = useAuth();
  const resetSuccess = searchParams.get('reset') === 'success';

  const handleTurnstileVerify = useCallback((token: string) => {
    setTurnstileToken(token);
  }, []);

  const handleTurnstileExpire = useCallback(() => {
    setTurnstileToken('');
  }, []);

  const handleTurnstileError = useCallback(() => {
    setTurnstileToken('');
    toast.error('Bot verification failed. Please retry the security check.');
  }, []);

  const handleSubmit = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!turnstileToken) {
      toast.error('Please complete the security verification first.');
      return;
    }
    setLoading(true);
    try {
      const { data, error } = await adminSignIn(email, password, turnstileToken);
      if (error || !data) throw new Error(error || 'Admin authentication failed');
      const profile = buildProfile(data);
      login(data.accessToken, profile, data.refreshToken);
      toast.success(`Access granted — welcome, ${profile.fullName}`);
      router.push('/admin');
      router.refresh();
    } catch (err: unknown) {
      const error = err as { message?: string };
      toast.error(error.message || 'Authentication failure. Check your credentials.');
      setTurnstileToken('');
      setTurnstileKey((prev) => prev + 1);
      setLoading(false);
    }
  };

  return (
    <div className="min-h-screen bg-[#0f1115] flex items-center justify-center px-4 py-16">
      <div className="w-full max-w-md">
        {/* Security badge */}
        <div className="flex items-center justify-center gap-2 mb-8">
          <LogoMark size={36} />
          <span className="text-xl font-display font-bold text-white tracking-tight">GoRentls</span>
        </div>

        <div className="bg-[#1a1d22] rounded-[var(--r-xl)] border border-white/10 shadow-2xl p-8">
          <div className="flex items-center gap-3 mb-6 pb-6 border-b border-white/10">
            <div className="w-10 h-10 bg-amber-500/10 rounded-lg flex items-center justify-center">
              <ShieldAlert className="w-5 h-5 text-amber-400" />
            </div>
            <div>
              <h1 className="text-lg font-display font-bold text-white">Administrative Access</h1>
              <p className="text-xs text-white/40">Restricted to authorized personnel only</p>
            </div>
          </div>

          {resetSuccess && (
            <div className="mb-5 rounded-xl border border-emerald-500/30 bg-emerald-500/10 px-4 py-3 text-xs font-medium text-emerald-300">
              Password updated successfully. Please sign in with your new credentials.
            </div>
          )}

          <form onSubmit={handleSubmit} className="space-y-5">
            <div className="space-y-4">
              <Input
                label="Admin Email"
                type="email"
                required
                value={email}
                onChange={e => setEmail(e.target.value)}
                placeholder="admin@gorentls.com"
                leftIcon={<Mail className="w-4 h-4" />}
                className="bg-card/5 border-white/10 text-white focus:ring-amber-500/50"
              />

              <Input
                label="Password"
                type="password"
                required
                value={password}
                onChange={e => setPassword(e.target.value)}
                placeholder="••••••••"
                leftIcon={<Lock className="w-4 h-4" />}
                className="bg-card/5 border-white/10 text-white focus:ring-amber-500/50"
              />
            </div>

            <Turnstile
              key={turnstileKey}
              theme="dark"
              onVerify={handleTurnstileVerify}
              onExpire={handleTurnstileExpire}
              onError={handleTurnstileError}
            />

            <Button
              type="submit"
              loading={loading}
              disabled={loading || !turnstileToken}
              className="w-full py-3.5 bg-amber-500 text-black hover:bg-amber-400 mt-2"
            >
              Access Control Panel
            </Button>
          </form>

          <div className="mt-6 pt-5 border-t border-white/10 text-center">
            <Link href="/login" className="text-xs text-white/30 hover:text-white/60 transition-colors">
              ← Return to public sign-in
            </Link>
          </div>
        </div>

        <p className="text-center text-xs text-white/20 mt-6">
          Unauthorized access attempts are logged and reported.
        </p>
      </div>
    </div>
  );
}

export default function AdminLoginPage() {
  return (
    <Suspense
      fallback={
        <div className="min-h-screen bg-[#0f1115] flex items-center justify-center">
          <div className="w-8 h-8 border-2 border-amber-500/30 border-t-amber-500 rounded-full animate-spin" />
        </div>
      }
    >
      <AdminLoginForm />
    </Suspense>
  );
}
