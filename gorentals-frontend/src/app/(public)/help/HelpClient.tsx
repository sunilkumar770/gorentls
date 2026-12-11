'use client';

import { useState, useMemo, type FormEvent } from 'react';
import { ChevronDown, Search, MessageCircle, ShieldCheck, CreditCard, Package, ThumbsUp, ThumbsDown, Mail, CheckCircle2, Loader2 } from 'lucide-react';
import { Button } from '@/components/ui/Button';
import { Input } from '@/components/ui/Input';
import { Turnstile } from '@/components/ui/Turnstile';
import toast from 'react-hot-toast';

const FAQ_SECTIONS = [
  {
    icon: Package,
    title: 'How It Works',
    color: 'var(--primary)',
    bg: 'rgba(1, 105, 111, 0.1)',
    faqs: [
      { q: 'What is GoRentls?', a: 'GoRentls is a travel-vehicle marketplace where you can rent commercial travel vehicles, tourist coaches, tempo travellers, and cars from KYC-verified travel agencies and fleet operators across Hyderabad and major cities.' },
      { q: 'How do I rent a vehicle?', a: 'Browse the directory, select your vehicle, choose your rental dates, and click "Reserve." The owner will confirm your booking within 24 hours.' },
      { q: 'How do I list my vehicles?', a: 'Create an account and select "List Vehicles" during signup — or upgrade from your dashboard. Use the "List Fleet" button to list vehicles for rent.' },
      { q: 'How long can I rent for?', a: 'Rental durations are flexible — from 1 day to several months, depending on availability set by the owner.' },
    ],
  },
  {
    icon: CreditCard,
    title: 'Payments & Pricing',
    color: 'var(--primary)',
    bg: 'rgba(1, 105, 111, 0.08)',
    faqs: [
      { q: 'How does payment work?', a: 'We use Razorpay for secure advance booking token payments. You pay the booking token online to lock your dates, and settle the remaining charter balance directly with the operator at handover.' },
      { q: 'What is the platform fee?', a: 'Fleet operators pay 0% listing and commission fees (operators keep 100% of listed charter rates). Travelers pay a transparent platform fee on the advance booking token at checkout.' },
      { q: 'When do I get the security deposit back?', a: 'Your security deposit is released within 48 hours after the owner confirms the vehicle was returned undamaged.' },
      { q: 'Can I cancel a booking?', a: 'Yes — pending bookings can be cancelled from your dashboard before owner confirmation. Policies may vary for already-confirmed bookings.' },
    ],
  },
  {
    icon: ShieldCheck,
    title: 'Safety & Trust',
    color: 'var(--primary)',
    bg: 'rgba(1, 105, 111, 0.12)',
    faqs: [
      { q: 'Are owners verified?', a: 'Yes. All owners complete KYC (Know Your Customer) identity verification before they can publish any listings.' },
      { q: 'What if a vehicle is damaged?', a: 'Document odometer, fuel, and exterior condition at pickup and return. Our support team mediates any damage claims based on timestamped handover evidence.' },
      { q: 'What if I have a dispute?', a: 'Contact our support team through the Help Center and we will mediate the dispute within 3 business days of receiving all evidence.' },
    ],
  },
  {
    icon: MessageCircle,
    title: 'Account & Support',
    color: 'var(--primary)',
    bg: 'rgba(1, 105, 111, 0.06)',
    faqs: [
      { q: 'How do I become an owner?', a: 'Choose "List Vehicles" when signing up, or switch roles from your dashboard settings after completing KYC verification.' },
      { q: 'How do I contact support?', a: 'Email us at support@gorentls.com. We respond within 4 hours during business hours (9am–6pm IST, Monday–Saturday).' },
      { q: 'Is my data secure?', a: 'Yes. We use industry-standard encryption and never store payment card details. See our Privacy Policy for full details.' },
    ],
  },
];

function FAQItem({ q, a, forceOpen }: { q: string; a: string; forceOpen: boolean }) {
  const [helpful, setHelpful] = useState<boolean | null>(null);

  return (
    <details open={forceOpen || undefined} className="group border-b border-[var(--border)] last:border-0">
      <summary className="w-full flex justify-between items-center py-5 text-left gap-6 list-none cursor-pointer [&::-webkit-details-marker]:hidden">
        <span className="font-semibold text-[var(--text)] text-sm leading-snug">{q}</span>
        <ChevronDown className="w-4 h-4 text-[var(--primary)] shrink-0 transition-transform duration-200 group-open:rotate-180" />
      </summary>
      <div className="pb-5 space-y-4">
        <p className="text-[var(--text-muted)] leading-relaxed text-sm">{a}</p>
        <div className="flex items-center gap-3 text-xs text-[var(--text-faint)]">
          <span>Was this helpful?</span>
          <Button
            variant={helpful === true ? 'secondary' : 'ghost'}
            size="sm"
            onClick={(e) => {
              e.preventDefault();
              setHelpful(true);
            }}
            className={`h-8 px-3 rounded-full ${helpful === true ? 'bg-[var(--primary-light)] text-[var(--primary)] border-[var(--primary)]' : ''}`}
          >
            <ThumbsUp className="w-3 h-3 mr-1.5" /> Yes
          </Button>
          <Button
            variant={helpful === false ? 'secondary' : 'ghost'}
            size="sm"
            onClick={(e) => {
              e.preventDefault();
              setHelpful(false);
            }}
            className={`h-8 px-3 rounded-full ${helpful === false ? 'bg-red-50 text-red-600 border-red-100' : ''}`}
          >
            <ThumbsDown className="w-3 h-3 mr-1.5" /> No
          </Button>
        </div>
      </div>
    </details>
  );
}

export default function HelpPage() {
  const [search, setSearch] = useState('');
  const [name, setName] = useState('');
  const [email, setEmail] = useState('');
  const [message, setMessage] = useState('');
  const [submitting, setSubmitting] = useState(false);
  const [submittedRefId, setSubmittedRefId] = useState<string | null>(null);
  const [turnstileToken, setTurnstileToken] = useState('');
  const [turnstileKey, setTurnstileKey] = useState(0);

  const hasTurnstileKey = Boolean(process.env.NEXT_PUBLIC_TURNSTILE_SITE_KEY);
  const shouldRenderTurnstile = hasTurnstileKey || process.env.NODE_ENV !== 'production';

  const handleSupportSubmit = async (e: FormEvent) => {
    e.preventDefault();
    const trimmedName = name.trim();
    const trimmedEmail = email.trim();
    const trimmedMessage = message.trim();

    if (trimmedName.length < 2) {
      toast.error('Please enter your name (at least 2 characters).');
      return;
    }
    if (!trimmedEmail) {
      toast.error('Please enter a valid email address.');
      return;
    }
    if (trimmedMessage.length < 10) {
      toast.error('Please describe how we can help (at least 10 characters).');
      return;
    }
    if (hasTurnstileKey && !turnstileToken) {
      toast.error('Please complete the security verification.');
      return;
    }

    setSubmitting(true);
    try {
      const res = await fetch('/api/contact', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({
          name: trimmedName,
          email: trimmedEmail,
          message: trimmedMessage,
          turnstileToken: turnstileToken || undefined,
        }),
      });
      const data = await res.json().catch(() => ({}));

      if (!res.ok) {
        toast.error(data.message || data.error || 'Failed to send support request. Please try again.');
        setTurnstileToken('');
        setTurnstileKey((k) => k + 1);
        return;
      }

      setSubmittedRefId(typeof data.referenceId === 'string' ? data.referenceId : 'submitted');
      setName('');
      setEmail('');
      setMessage('');
      setTurnstileToken('');
      setTurnstileKey((k) => k + 1);
      toast.success('Support request sent! Our team will respond shortly.');
    } catch {
      toast.error('Unable to connect right now. Please try again.');
    } finally {
      setSubmitting(false);
    }
  };

  const filtered = useMemo(() => {
    return FAQ_SECTIONS.map(s => ({
      ...s,
      faqs: s.faqs.filter(f =>
        !search || 
        f.q.toLowerCase().includes(search.toLowerCase()) || 
        f.a.toLowerCase().includes(search.toLowerCase())
      ),
    })).filter(s => s.faqs.length > 0);
  }, [search]);

  return (
    <div className="min-h-screen bg-[var(--bg)] pt-10 pb-24">
      <div className="max-w-4xl mx-auto px-4 sm:px-6 lg:px-8 w-full">

        {/* Header */}
        <div className="mb-14 pb-10 border-b border-[var(--border)] text-center">
          <p className="text-xs font-bold uppercase tracking-[0.3em] text-[var(--primary)] mb-3">Support</p>
          <h1 className="text-5xl md:text-6xl font-display font-bold tracking-tight text-[var(--text)] leading-[0.9] mb-4">
            Help <span className="text-[var(--primary)]">Center</span>
          </h1>
          <p className="text-lg text-[var(--text-muted)] font-medium max-w-lg mx-auto mb-10">
            Everything you need to know about renting and listing on GoRentls.
          </p>
          {/* Search */}
          <div className="relative max-w-md mx-auto">
            <Input
              value={search}
              onChange={e => setSearch(e.target.value)}
              placeholder="Search help articles..."
              leftIcon={<Search className="w-4 h-4" />}
              className="bg-[var(--bg-card)] shadow-sm"
            />
          </div>
        </div>

        {/* FAQ Sections */}
        <div className="space-y-6">
          {filtered.length === 0 ? (
            <div className="bg-[var(--bg-card)] rounded-[var(--r-xl)] p-12 text-center border border-[var(--border)]">
              <p className="text-[var(--text-muted)] font-medium">No articles match &ldquo;{search}&rdquo;. Try a different term.</p>
            </div>
          ) : filtered.map(section => {
            const Icon = section.icon;
            return (
              <div key={section.title} className="bg-[var(--bg-card)] rounded-[var(--r-xl)] p-7 shadow-card border border-[var(--border)]">
                <div className="flex items-center gap-4 mb-6 pb-5 border-b border-[var(--border)]">
                  <div className="w-11 h-11 rounded-[var(--r-md)] flex items-center justify-center flex-shrink-0" style={{ backgroundColor: section.bg }}>
                    <Icon className="w-5 h-5" style={{ color: section.color }} />
                  </div>
                  <h2 className="text-lg font-display font-bold text-[var(--text)]">{section.title}</h2>
                </div>
                <div>
                  {section.faqs.map(faq => <FAQItem key={faq.q} q={faq.q} a={faq.a} forceOpen={!!search} />)}
                </div>
              </div>
            );
          })}
        </div>

        {/* Contact Form CTA */}
        <div className="mt-12 bg-[var(--primary)] rounded-[var(--r-xl)] p-10 text-white text-center">
          <h2 className="text-2xl font-display font-bold mb-2">Still have questions?</h2>
          <p className="text-white/80 text-sm mb-7">Our team is here to help, Monday to Saturday, 9am–6pm IST.</p>
          {submittedRefId ? (
            <div className="max-w-md mx-auto bg-white/10 border border-white/20 rounded-[var(--r-lg)] p-6 text-center space-y-3">
              <div className="w-11 h-11 rounded-full bg-emerald-500/20 text-emerald-200 flex items-center justify-center mx-auto">
                <CheckCircle2 className="w-6 h-6" />
              </div>
              <h3 className="text-lg font-bold text-white">Support request received</h3>
              <p className="text-sm text-white/85">
                We have received your message and will reply to your email within 4 business hours.
              </p>
              {submittedRefId !== 'submitted' && (
                <p className="text-xs text-white/70">
                  Reference ID: <code className="font-mono font-semibold text-white">{submittedRefId}</code>
                </p>
              )}
              <Button
                type="button"
                variant="secondary"
                size="sm"
                onClick={() => setSubmittedRefId(null)}
                className="bg-card text-[var(--primary)] hover:bg-card/90 mt-2"
              >
                Send another message
              </Button>
            </div>
          ) : (
            <form className="max-w-md mx-auto space-y-4" onSubmit={handleSupportSubmit}>
              <Input
                type="text"
                value={name}
                onChange={(e) => setName(e.target.value)}
                placeholder="Your full name"
                required
                minLength={2}
                maxLength={120}
                disabled={submitting}
                className="bg-card/10 border-white/20 text-white placeholder-white/50 focus:ring-white"
              />
              <Input
                type="email"
                value={email}
                onChange={(e) => setEmail(e.target.value)}
                placeholder="Your email address"
                required
                disabled={submitting}
                className="bg-card/10 border-white/20 text-white placeholder-white/50 focus:ring-white"
              />
              <textarea
                value={message}
                onChange={(e) => setMessage(e.target.value)}
                placeholder="How can we help you?"
                required
                minLength={10}
                maxLength={3000}
                rows={3}
                disabled={submitting}
                className="w-full bg-card/10 border border-white/20 px-4 py-3 rounded-[var(--r-md)] text-white placeholder-white/50 focus:outline-none focus:ring-2 focus:ring-white transition-all text-sm resize-none"
              />
              {shouldRenderTurnstile && (
                <div className="flex justify-center">
                  <Turnstile key={turnstileKey} onVerify={setTurnstileToken} />
                </div>
              )}
              <Button
                type="submit"
                variant="secondary"
                size="md"
                disabled={submitting}
                className="w-full bg-card text-[var(--primary)] hover:bg-card/90"
              >
                {submitting ? (
                  <>
                    <Loader2 className="w-4 h-4 mr-2 animate-spin" /> Sending...
                  </>
                ) : (
                  <>
                    <Mail className="w-4 h-4 mr-2" /> Send Message
                  </>
                )}
              </Button>
            </form>
          )}
        </div>
      </div>
    </div>
  );
}
