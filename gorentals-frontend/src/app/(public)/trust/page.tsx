import Link from 'next/link';
import { ShieldCheck, UserCheck, CreditCard, HelpCircle } from 'lucide-react';

export const metadata = {
  title: 'Trust & Safety Center',
  description: 'Learn about our KYC verification procedures, advance booking token protection, and how GoRentls keeps commercial travel vehicle charters safe across Hyderabad and India.',
  alternates: { canonical: 'https://www.gorentls.com/trust' },
};

const PILLARS = [
  {
    icon: UserCheck,
    title: '1. KYC & Fleet Verification',
    description: 'We verify the identity of every travel agency and fleet operator on our platform. Operators must submit PAN, GST/business registration, and bank verification before listing any vehicle.',
  },
  {
    icon: CreditCard,
    title: '2. Booking Token & Settlement Protection',
    description: 'When you reserve a vehicle, your advance booking token is processed securely via Razorpay to lock your trip dates. The remaining charter balance is settled directly with the operator at vehicle handover.',
  },
  {
    icon: ShieldCheck,
    title: '3. Handover & Mediation',
    description: 'We provide structured guidelines for inspecting vehicles at pickup and return. In the rare case of a dispute, our support team mediates based on timestamped odometer, fuel, and walkaround evidence.',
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
            How we protect owners, renters, and commercial fleets across Hyderabad.
          </p>
        </div>

        {/* Pillars grid */}
        <div className="grid grid-cols-1 md:grid-cols-3 gap-6 mb-12">
          {PILLARS.map((p, idx) => {
            const Icon = p.icon;
            const metricLabel = idx === 0 ? 'Operator Screening' : idx === 1 ? 'Token Checkout' : 'Dispute Review';
            const metricValue = idx === 0 ? 'Mandatory KYC' : idx === 1 ? 'Razorpay Verified' : 'Photo Evidence';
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
                  <span className="text-xs font-bold text-[var(--text-muted)] uppercase tracking-wider">{metricLabel}</span>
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
                <strong>Odometer, Fuel &amp; Exterior Walkaround:</strong> Capture timestamped photos/videos of all four sides, tyres, windshield, odometer reading, and fuel gauge at pickup and return.
              </li>
              <li>
                <strong>Verify Permits &amp; Documents:</strong> Check the vehicle RC, valid commercial/tourist permit, fitness certificate, and active insurance before departure.
              </li>
              <li>
                <strong>Test Cabin &amp; Safety Controls:</strong> Verify AC cooling, headlights, indicators, horn, seatbelts, spare tyre, and first-aid kit in person.
              </li>
            </ul>
          </div>
        </div>

        {/* FAQ Link */}
        <div className="mt-8 flex flex-col sm:flex-row gap-4 items-center justify-between text-sm">
          <Link href="/dashboard/kyc" className="text-[var(--primary)] font-semibold hover:underline">
            Check operator verification checklist →
          </Link>
          <Link href="/help" className="text-[var(--text-muted)] hover:text-[var(--text)] transition-colors flex items-center gap-1.5">
            <HelpCircle className="w-4 h-4" /> Need help? Visit Help Center
          </Link>
        </div>
      </div>
    </div>
  );
}
