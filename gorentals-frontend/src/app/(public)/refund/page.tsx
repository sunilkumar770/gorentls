import Link from 'next/link';
import { HelpCircle, RefreshCcw, ShieldCheck, Clock } from 'lucide-react';

export const metadata = {
  title: 'Refund & Cancellation Policy — GoRentls',
  description: 'Understand GoRentls policy on refunds, security deposit release timelines, booking cancellations, and dispute resolutions.',
  alternates: { canonical: 'https://www.gorentls.com/refund' },
};

const SECTIONS = [
  {
    icon: Clock,
    title: '1. Booking Cancellations',
    content: 'Renters can cancel any booking request for a full refund at any time before the owner confirms the booking. Once a booking is confirmed by the owner, a full refund of the base rental amount and security deposit is eligible only if the cancellation occurs at least 24 hours prior to the scheduled rental start time. Cancellations within 24 hours of the start time may be subject to a cancellation fee of 50% of the base rental amount.',
  },
  {
    icon: RefreshCcw,
    title: '2. Security Deposit Returns',
    content: 'Security deposits are held in a secure escrow system during the rental period. The deposit is automatically scheduled for release back to the renter within 48 hours of the owner confirming the safe return of the item in its original condition. If any damage or issue is reported, the release is paused pending dispute resolution.',
  },
  {
    icon: ShieldCheck,
    title: '3. Dispute Mediation & Processing',
    content: 'In the event of a dispute regarding damages or late returns, GoRentls Support will mediate between the owner and renter. Both parties must submit photo or video evidence within 24 hours of the rental end date. Dispute investigations are completed, and final refund decisions are executed, within 3 business days of receiving all evidence.',
  },
  {
    icon: HelpCircle,
    title: '4. Bank Settlement Timelines',
    content: 'Once a refund is approved and processed by GoRentls, the funds are routed via Razorpay to the original payment source. Refunded amounts typically appear in the user bank account or credit card statement within 5–7 business days, depending on the issuing bank.',
  },
];

export default function RefundPage() {
  return (
    <div className="min-h-screen bg-[var(--bg)] pt-10 pb-24">
      <div className="max-w-4xl mx-auto px-4 sm:px-6 lg:px-8 w-full">
        {/* Header */}
        <div className="mb-12 pb-8 border-b border-[var(--border)] text-center">
          <p className="text-xs font-bold uppercase tracking-[0.3em] text-[var(--primary)] mb-3">Policies</p>
          <h1 className="text-4xl md:text-5xl font-display font-bold tracking-tight text-[var(--text)] leading-tight mb-4">
            Refund & <span className="text-[var(--primary)]">Cancellation</span>
          </h1>
          <p className="text-[var(--text-muted)] text-base font-medium max-w-lg mx-auto">
            Fair guidelines to protect both renters and equipment owners.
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
            Questions about a specific refund or booking dispute? Contact our billing desk at{' '}
            <a href="mailto:support@gorentls.com" className="text-[var(--primary)] font-semibold hover:underline">
              support@gorentls.com
            </a>{' '}
            including your Booking ID.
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
