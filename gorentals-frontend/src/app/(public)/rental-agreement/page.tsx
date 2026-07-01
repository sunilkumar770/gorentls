import Link from 'next/link';
import { Shield, Info, FileText, CheckCircle } from 'lucide-react';

export const metadata = {
  title: 'Standard Rental Agreement Template — GoRentls',
  description: 'Review the standard rental agreement terms applied to transactions between renters and owners on GoRentls.',
  alternates: { canonical: 'https://www.gorentls.com/rental-agreement' },
};

const SECTIONS = [
  {
    icon: FileText,
    title: '1. Standard Agreement Terms',
    content: 'This Rental Agreement is formed directly between the Owner and the Renter once a booking is confirmed and payment is completed. GoRentls is not a party to this agreement and acts solely as an escrow and booking platform facilitator.',
  },
  {
    icon: Info,
    title: '2. Equipment Condition & Handover',
    content: 'The Owner agrees to deliver the equipment in good, safe, working order. The Renter is responsible for inspecting the item at the time of handover and documenting any pre-existing wear or damage by uploading photos/videos. By proceeding with handover, the Renter accepts the item as is.',
  },
  {
    icon: Shield,
    title: '3. Use and Liability',
    content: 'The Renter agrees to use the equipment only for its intended purpose and in compliance with all local laws and safety guidelines. The Renter assumes all risk of loss, theft, damage, or destruction of the equipment during the rental period. Sub-leasing or transferring the equipment to third parties is strictly prohibited.',
  },
  {
    icon: CheckCircle,
    title: '4. Returns and Late Fees',
    content: 'The Renter must return the equipment to the Owner on or before the rental end date and time in the same condition received. Late returns without prior Owner approval are subject to additional daily rental rates plus a late fee of up to 50% of the daily rate.',
  },
];

export default function RentalAgreementPage() {
  return (
    <div className="min-h-screen bg-[var(--bg)] pt-10 pb-24">
      <div className="max-w-4xl mx-auto px-4 sm:px-6 lg:px-8 w-full">
        {/* Header */}
        <div className="mb-12 pb-8 border-b border-[var(--border)] text-center">
          <p className="text-xs font-bold uppercase tracking-[0.3em] text-[var(--primary)] mb-3">Legal</p>
          <h1 className="text-4xl md:text-5xl font-display font-bold tracking-tight text-[var(--text)] leading-tight mb-4">
            Rental <span className="text-[var(--primary)]">Agreement</span>
          </h1>
          <p className="text-[var(--text-muted)] text-base font-medium max-w-lg mx-auto">
            Standard peer-to-peer terms that apply to every transaction on our platform.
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
            Need customized contract templates or corporate leases? Write to our business legal desk at{' '}
            <a href="mailto:legal@gorentls.com" className="text-[var(--primary)] font-semibold hover:underline">
              legal@gorentls.com
            </a>.
          </p>
        </div>

        <div className="mt-8 flex flex-col sm:flex-row gap-4 items-center justify-between text-sm">
          <Link href="/terms" className="text-[var(--primary)] font-semibold hover:underline">
            Read Terms of Service →
          </Link>
          <Link href="/privacy" className="text-[var(--primary)] font-semibold hover:underline">
            Read Privacy Policy →
          </Link>
        </div>
      </div>
    </div>
  );
}
