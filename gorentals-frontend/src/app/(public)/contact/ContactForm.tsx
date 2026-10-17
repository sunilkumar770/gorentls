'use client';

import { useState, FormEvent } from 'react';
import { Button } from '@/components/ui/Button';
import { Input } from '@/components/ui/Input';
import { Loader2, CheckCircle2, AlertTriangle } from 'lucide-react';
import { Turnstile } from '@/components/ui/Turnstile';
import { toast } from 'react-hot-toast';

export default function ContactForm() {
  const [name, setName] = useState('');
  const [email, setEmail] = useState('');
  const [message, setMessage] = useState('');
  const [status, setStatus] = useState<'idle' | 'loading' | 'success' | 'error'>('idle');
  const [turnstileToken, setTurnstileToken] = useState('');

  const isProd = process.env.NODE_ENV === 'production';
  const hasTurnstileKey = Boolean(process.env.NEXT_PUBLIC_TURNSTILE_SITE_KEY);
  const shouldRenderTurnstile = hasTurnstileKey || !isProd;

  const handleSubmit = async (e: FormEvent) => {
    e.preventDefault();
    if (!name || !email || !message) {
      toast.error('Please fill in all required fields');
      setStatus('error');
      return;
    }

    setStatus('loading');

    // Turnstile Verification Check:
    // If Turnstile is configured, require token.
    // If unconfigured in production, safely bypass turnstile verification.
    if (hasTurnstileKey && !turnstileToken) {
      toast.error('Please complete security verification');
      setStatus('error');
      return;
    }

    if (turnstileToken && (hasTurnstileKey || !isProd)) {
      try {
        const verifyRes = await fetch('/api/auth/verify-turnstile', {
          method: 'POST',
          headers: { 'Content-Type': 'application/json' },
          body: JSON.stringify({ token: turnstileToken }),
        });
        if (!verifyRes.ok) {
          setStatus('error');
          return;
        }
      } catch (err) {
        setStatus('error');
        return;
      }
    }

    try {
      // Simulate API submission
      await new Promise((resolve) => setTimeout(resolve, 1200));
      setStatus('success');
      setName('');
      setEmail('');
      setMessage('');
    } catch (err) {
      console.error(err);
      setStatus('error');
    }
  };

  if (status === 'success') {
    return (
      <div className="bg-emerald-500/10 border border-emerald-500/20 rounded-2xl p-6 text-center animate-in fade-in duration-300">
        <div className="w-12 h-12 bg-emerald-500/20 text-emerald-600 dark:text-emerald-400 rounded-full flex items-center justify-center mx-auto mb-4">
          <CheckCircle2 className="w-6 h-6" />
        </div>
        <h3 className="text-lg font-bold text-text-primary mb-1">Message Sent!</h3>
        <p className="text-text-secondary text-sm mb-4">
          Thank you for reaching out. Our support team will get back to you within 4 hours.
        </p>
        <Button onClick={() => setStatus('idle')} variant="secondary" className="px-6 py-2 text-xs font-bold">
          Send another message
        </Button>
      </div>
    );
  }

  return (
    <form className="space-y-4" onSubmit={handleSubmit}>
      {status === 'error' && (
        <div className="bg-red-500/10 border border-red-500/20 rounded-xl p-4 flex items-start gap-3 text-red-600 dark:text-red-400 text-xs">
          <AlertTriangle className="w-4 h-4 shrink-0 mt-0.5" />
          <div>
            <span className="font-bold">Submission failed.</span> Please check your connection and try again.
          </div>
        </div>
      )}

      <div className="space-y-1">
        <label htmlFor="fullName" className="text-xs font-semibold text-[var(--text-muted)]">
          Full Name
        </label>
        <Input
          id="fullName"
          type="text"
          placeholder="Your Name"
          value={name}
          onChange={(e) => setName(e.target.value)}
          required
          disabled={status === 'loading'}
          className="text-sm"
        />
      </div>

      <div className="space-y-1">
        <label htmlFor="emailAddress" className="text-xs font-semibold text-[var(--text-muted)]">
          Email Address
        </label>
        <Input
          id="emailAddress"
          type="email"
          placeholder="email@example.com"
          value={email}
          onChange={(e) => setEmail(e.target.value)}
          required
          disabled={status === 'loading'}
          className="text-sm"
        />
      </div>

      <div className="space-y-1">
        <label htmlFor="contactMessage" className="text-xs font-semibold text-[var(--text-muted)]">
          Message
        </label>
        <textarea
          id="contactMessage"
          placeholder="Tell us what you need help with..."
          value={message}
          onChange={(e) => setMessage(e.target.value)}
          required
          disabled={status === 'loading'}
          rows={4}
          className="w-full bg-[var(--bg)] border border-[var(--border)] px-4 py-3 rounded-[var(--r-md)] text-[var(--text)] placeholder-[var(--text-faint)] focus:outline-none focus:ring-2 focus:ring-[var(--primary)] transition-all text-sm resize-none disabled:opacity-50"
        />
      </div>

      {/* Turnstile Verification Widget */}
      {shouldRenderTurnstile && <Turnstile onVerify={setTurnstileToken} />}

      <Button type="submit" disabled={status === 'loading'} className="w-full flex items-center justify-center gap-2">
        {status === 'loading' && <Loader2 className="w-4 h-4 animate-spin" />}
        {status === 'loading' ? 'Sending Message...' : 'Submit Message'}
      </Button>
    </form>
  );
}
