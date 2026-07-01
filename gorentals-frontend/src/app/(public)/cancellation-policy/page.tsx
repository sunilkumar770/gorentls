import Link from 'next/link';
import { HelpCircle, RefreshCcw, ShieldCheck, Clock } from 'lucide-react';

export const metadata = {
  title: 'Cancellation & Refund Policy — GoRentls',
  description: 'Understand GoRentls policy on renter cancellations, partial refunds, security deposit release timelines, and owner cancellations.',
  alternates: { canonical: 'https://www.gorentls.com/cancellation-policy' },
};

const SECTIONS = [
  {
    icon: Clock,
    title: '1. Renter Cancellation Policy',
    content: 'Renters may cancel any booking request for a full refund of all amounts paid (including base rent, security deposit, and platform fees) at any time before the owner confirms the booking. Once confirmed, cancellation eligibility depends on the time remaining before the rental start time.',
  },
  {
    icon: RefreshCcw,
    title: '2. Confirmed Booking Refund Windows',
    content: 'For cancellations made 24 hours or more before the scheduled start time, renters are eligible for a 100% refund of the base rental amount and the security deposit. For cancellations made within 24 hours of the scheduled start time, a cancellation fee of 50% of the base rental amount applies. The remaining 50% of the base rental and 100% of the security deposit will be refunded.',
  },
  {
    icon: ShieldCheck,
    title: '3. Owner Cancellations',
    content: 'If an owner cancels a confirmed booking at any time before handover, the renter will immediately receive a 100% refund of all charges, including the base rental, platform fees, and security deposit. Owners who cancel confirmed bookings without a valid emergency may be subject to platform penalties, listing demotion, or suspension.',
  },
  {
    icon: HelpCircle,
    title: '4. Security Deposit and Settlement',
    content: 'The security deposit is always refunded at 100% in case of any cancellation before handover. Approved refunds are processed automatically by our system and settled back to the original payment method via Razorpay within 5–7 business days.',
  },
];

export default function CancellationPolicyPage() {
  return (
    <div className="min-h-screen bg-[var(--bg)] pt-10 pb-24">
      <div className="max-w-4xl mx-auto px-4 sm:px-6 lg:px-8 w-full">
        {/* Header */}
        <div className="mb-12 pb-8 border-b border-[var(--border)] text-center">
          <p className="text-xs font-bold uppercase tracking-[0.3em] text-[var(--primary)] mb-3">Policies</p>
          <h1 className="text-4xl md:text-5xl font-display font-bold tracking-tight text-[var(--text)] leading-tight mb-4">
            Cancellation & <span className="text-[var(--primary)]">Refund</span>
          </h1>
          <p className="text-[var(--text-muted)] text-base font-medium max-w-lg mx-auto">
            Transparent refund rules protecting both renters and rental owners.
          </p>
        </div>

        {/* Content list */}
        <div className="space-y-6">
          {SECTIONS.map((section, idx) => {
            const Icon = section.icon;
            return (
              <div key={idx} className="bg-[var(--bg-card)] rounded-[var(--r-xl)] border border-[var(--border)] shadow-card p-6 md:p-8 flex gap-5 items-start">
                <div className="w-10 h-10 rounded-[var(--r-md)] bg-[var(--primary-light)] text-[var(--primary)] flex items-center justify-center shrink-0">
                  <Icon className="w-5 h-5" />
                </div>
                <div className="space-y-2">
                  <h2 className="text-lg font-display font-bold text-[var(--text)]">{section.title}</h2>
                  <p className="text-[var(--text-muted)] leading-relaxed text-sm">{section.content}</p>
                </div>
              </div>
            );
          })}
        </div>

        {/* Support email notice */}
        <div className="mt-8 bg-[var(--bg-card)] rounded-[var(--r-xl)] border border-[var(--border)] p-6 text-center text-sm">
          <p className="text-[var(--text-muted)]">
            Questions about a cancellation or partial refund? Contact support at{' '}
            <a href="mailto:support@gorentls.com" className="text-[var(--primary)] font-semibold hover:underline">
              support@gorentls.com
            </a>.
          </p>
        </div>

        <div className="mt-8 flex flex-col sm:flex-row gap-4 items-center justify-between text-sm">
          <Link href="/terms" className="text-[var(--primary)] font-semibold hover:underline">
            Read Terms of Service →
          </Link>
          <Link href="/help" className="text-[var(--text-muted)] hover:text-[var(--text)] transition-colors">
            Have questions? Visit Help Center
          </Link>
        </div>
      </div>
    </div>
  );
}
