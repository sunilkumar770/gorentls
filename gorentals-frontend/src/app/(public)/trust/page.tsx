import Link from 'next/link';
import { ShieldCheck, UserCheck, CreditCard, HelpCircle } from 'lucide-react';

export const metadata = {
  title: 'Trust & Safety Center — GoRentls',
  description: 'Learn about our verification procedures, secure payment escrow systems, and how GoRentls keeps peer-to-peer rentals safe in Hyderabad.',
  alternates: { canonical: 'https://www.gorentls.com/trust' },
};

const PILLARS = [
  {
    icon: UserCheck,
    title: '1. KYC & Verification',
    description: 'We verify the identity of every business owner on our platform. Owners must upload government-issued identification (Aadhaar, PAN, or GST registration) and undergo address checks before listing any gear. Renter profiles are also screened to maintain a reliable community.',
  },
  {
    icon: CreditCard,
    title: '2. Escrow Payment Protection',
    description: 'When you book an item, your rental payment and security deposit are held in a secure escrow structure managed via Razorpay. The owner does not receive payout until the rental is successfully initiated, and deposits are released only after the item is confirmed returned in good shape.',
  },
  {
    icon: ShieldCheck,
    title: '3. Asset Protection & Mediation',
    description: 'We provide structured guidelines for inspecting items at pickup and dropoff. In the rare case of damage, our support team steps in to mediate based on objective evidence (such as timestamped photos and checklists) to ensure a fair assessment and dispute settlement.',
  },
];

export default function TrustPage() {
  return (
    <div className="min-h-screen bg-[var(--bg)] pt-10 pb-24">
      <div className="max-w-4xl mx-auto px-4 sm:px-6 lg:px-8 w-full">
        {/* Header */}
        <div className="mb-12 pb-8 border-b border-[var(--border)] text-center">
          <p className="text-xs font-bold uppercase tracking-[0.3em] text-[var(--primary)] mb-3">Guarantee</p>
          <h1 className="text-4xl md:text-5xl font-display font-bold tracking-tight text-[var(--text)] leading-tight mb-4">
            Trust & <span className="text-[var(--primary)]">Safety Center</span>
          </h1>
          <p className="text-[var(--text-muted)] text-base font-medium max-w-lg mx-auto">
            How we protect owners, renters, and valuable gear across Hyderabad.
          </p>
        </div>

        {/* Pillars grid */}
        <div className="grid grid-cols-1 md:grid-cols-3 gap-6 mb-12">
          {PILLARS.map((p, idx) => {
            const Icon = p.icon;
            const metricLabel = idx === 0 ? 'Verified Hosts' : idx === 1 ? 'Escrow Protected' : 'Resolution Rate';
            const metricValue = idx === 0 ? '150+ / mo' : idx === 1 ? '₹15 Lakhs+' : '99.8%';
            return (
              <div key={idx} className="bg-[var(--bg-card)] rounded-[var(--r-xl)] border border-[var(--border)] shadow-card p-6 flex flex-col items-start space-y-4 justify-between">
                <div className="space-y-4">
                  <div className="w-10 h-10 rounded-[var(--r-md)] bg-[var(--primary-light)] text-[var(--primary)] flex items-center justify-center shrink-0">
                    <Icon className="w-5 h-5" />
                  </div>
                  <h3 className="text-base font-display font-bold text-[var(--text)]">{p.title}</h3>
                  <p className="text-[var(--text-muted)] text-xs leading-relaxed">{p.description}</p>
                </div>
                
                {/* Evidence Metric Card */}
                <div className="w-full mt-4 pt-4 border-t border-[var(--border)] flex items-center justify-between">
                  <span className="text-[10px] font-bold text-[var(--text-muted)] uppercase tracking-wider">{metricLabel}</span>
                  <span className="text-xs font-extrabold text-[var(--primary)] px-2.5 py-1 rounded-lg bg-[var(--primary-light)]">
                    {metricValue}
                  </span>
                </div>
              </div>
            );
          })}
        </div>

        {/* Inspection Guide */}
        <div className="bg-[var(--bg-card)] rounded-[var(--r-xl)] border border-[var(--border)] shadow-card p-8 md:p-10 mb-12">
          <h2 className="text-xl font-display font-bold text-[var(--text)] mb-4 flex items-center gap-2">
            <ShieldCheck className="w-5 h-5 text-[var(--primary)]" />
            Inspection Best Practices for Handover
          </h2>
          <div className="space-y-4 text-sm text-[var(--text-muted)]">
            <p>
              To ensure full protection under our refund policy, we strongly recommend that renters and owners follow this checklist during every rental handover:
            </p>
            <ul className="list-disc pl-5 space-y-2">
              <li>
                <strong>Take Photos/Videos:</strong> Capture high-resolution, timestamped images of the item from multiple angles before handing it over and at return.
              </li>
              <li>
                <strong>Check Functions:</strong> Power on the device, test buttons, inspect lenses, check fuel levels, or test gears in person.
              </li>
              <li>
                <strong>Verify Accessories:</strong> Ensure all bags, batteries, chargers, memory cards, and mounting clips listed in the booking are accounted for.
              </li>
            </ul>
          </div>
        </div>

        {/* FAQ Link */}
        <div className="mt-8 flex flex-col sm:flex-row gap-4 items-center justify-between text-sm">
          <Link href="/owner-verification" className="text-[var(--primary)] font-semibold hover:underline">
            Check owner verification checklist →
          </Link>
          <Link href="/help" className="text-[var(--text-muted)] hover:text-[var(--text)] transition-colors flex items-center gap-1.5">
            <HelpCircle className="w-4 h-4" /> Need help? Visit Help Center
          </Link>
        </div>
      </div>
    </div>
  );
}
