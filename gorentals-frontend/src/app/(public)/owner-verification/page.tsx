import Link from 'next/link';
import { CheckSquare, UploadCloud, ShieldAlert, Award, ArrowRight } from 'lucide-react';

export const metadata = {
  title: 'Owner Verification Checklist',
  description: 'Learn about the required documents and steps to get your owner profile verified and list your equipment on GoRentls.',
  alternates: { canonical: 'https://www.gorentls.com/owner-verification' },
};

const DOCUMENTS = [
  {
    title: 'Government Identity Proof',
    desc: 'Individual store owners submit their verified PAN Card. The PAN holder name must match your settlement bank account name exactly. In accordance with the DPDP Act 2023, raw Aadhaar numbers or unmasked scans are strictly never requested or stored.',
  },
  {
    title: 'Business Registration & Tax Status',
    desc: 'For corporate, LLP, or registered partnership stores, enter your 15-character GSTIN. Unregistered micro-stores are fully supported with statutory turnover self-declarations.',
  },
  {
    title: 'Bank Settlement & Operating Licence',
    desc: 'Bank account number and IFSC code for direct payouts. Commercial vehicle fleet operators also provide their valid Rent-a-Cab or Rent-a-Motor Cycle licence.',
  },
];

const STEPS = [
  { title: '1. Register Owner Account', desc: 'Choose "List Equipment" during signup or switch roles in your profile.' },
  { title: '2. Complete Store Onboarding', desc: 'Securely submit your store profile, PAN, settlement bank, and DPDP privacy consents.' },
  { title: '3. Compliance Verification', desc: 'Our trust and compliance desk reviews your submission within 24–48 hours.' },
  { title: '4. Build Catalog & Go Live', desc: 'Add equipment to your catalog in draft mode. Listings automatically go live once store verification completes!' },
];

export default function OwnerVerificationPage() {
  return (
    <div className="min-h-screen bg-[var(--bg)] pt-10 pb-24">
      <div className="max-w-4xl mx-auto px-4 sm:px-6 lg:px-8 w-full">
        {/* Header */}
        <div className="mb-12 pb-8 border-b border-[var(--border)] text-center">
          <p className="text-xs font-bold uppercase tracking-[0.3em] text-[var(--primary)] mb-3">Onboarding</p>
          <h1 className="text-4xl md:text-5xl font-display font-bold tracking-tight text-[var(--text)] leading-tight mb-4">
            Owner <span className="text-[var(--primary)]">Verification</span>
          </h1>
          <p className="text-[var(--text-muted)] text-base font-medium max-w-lg mx-auto mb-6">
            Get verified, build renter trust, and begin earning on GoRentls safely.
          </p>
          <div>
            <Link
              href="/dashboard/kyc"
              className="inline-flex items-center gap-2 px-6 py-3 rounded-[var(--r-md)] bg-[var(--primary)] text-white font-semibold text-sm hover:opacity-90 transition-opacity shadow-sm"
            >
              Start Store Verification Now <ArrowRight className="w-4 h-4" />
            </Link>
          </div>
        </div>

        {/* Verification Levels Explainer */}
        <div className="bg-[var(--bg-card)] rounded-[var(--r-xl)] border border-[var(--border)] shadow-card p-8 md:p-10 mb-8 flex flex-col md:flex-row items-center gap-6">
          <div className="w-16 h-16 rounded-full bg-[var(--primary-light)] flex items-center justify-center text-[var(--primary)] shrink-0">
            <Award className="w-8 h-8" />
          </div>
          <div className="space-y-2">
            <h2 className="text-xl font-display font-bold text-[var(--text)]">Why Get Verified?</h2>
            <p className="text-[var(--text-muted)] text-sm leading-relaxed">
              Renters selectively choose verified profiles to avoid disputes. Verified owners receive a <strong>Verified Owner</strong> badge, get priority placement in local search results, enjoy 100% earnings retention with 0% platform commissions on every booking, and qualify for automated direct payouts.
            </p>
          </div>
        </div>

        {/* Required Documents Grid */}
        <div className="space-y-6 mb-12">
          <h2 className="text-xl font-display font-bold text-[var(--text)] mb-4 flex items-center gap-2">
            <CheckSquare className="w-5 h-5 text-[var(--primary)]" />
            Required KYC Documents
          </h2>
          <div className="grid grid-cols-1 md:grid-cols-3 gap-6">
            {DOCUMENTS.map((doc, idx) => (
              <div key={idx} className="bg-[var(--bg-card)] rounded-[var(--r-xl)] border border-[var(--border)] shadow-card p-6 space-y-3">
                <div className="w-8 h-8 rounded-full bg-[var(--primary-light)] text-[var(--primary)] flex items-center justify-center font-bold text-sm">
                  {idx + 1}
                </div>
                <h3 className="text-sm font-display font-bold text-[var(--text)] leading-snug">{doc.title}</h3>
                <p className="text-[var(--text-muted)] text-xs leading-relaxed">{doc.desc}</p>
              </div>
            ))}
          </div>
        </div>

        {/* Onboarding steps list */}
        <div className="bg-[var(--bg-card)] rounded-[var(--r-xl)] border border-[var(--border)] shadow-card p-8 md:p-10 mb-12">
          <h2 className="text-xl font-display font-bold text-[var(--text)] mb-6 flex items-center gap-2">
            <UploadCloud className="w-5 h-5 text-[var(--primary)]" />
            Verification Process Steps
          </h2>
          <div className="grid grid-cols-1 sm:grid-cols-2 md:grid-cols-4 gap-6">
            {STEPS.map((step, idx) => (
              <div key={idx} className="space-y-2">
                <h3 className="text-sm font-bold text-[var(--primary)]">{step.title}</h3>
                <p className="text-[var(--text-muted)] text-xs leading-relaxed">{step.desc}</p>
              </div>
            ))}
          </div>
        </div>

        {/* Security Warning */}
        <div className="bg-amber-50 dark:bg-amber-950/20 border border-amber-200 dark:border-amber-900/30 rounded-[var(--r-xl)] p-6 flex gap-4 items-start">
          <ShieldAlert className="w-5 h-5 text-amber-600 shrink-0 mt-0.5" />
          <div className="space-y-1">
            <h4 className="text-sm font-bold text-amber-800 dark:text-amber-400">Sensitive Information Security</h4>
            <p className="text-amber-700 dark:text-amber-500/80 text-xs leading-relaxed">
              We encrypt all uploaded documents at rest in private storage buckets. In full compliance with DPDP regulations, raw Aadhaar numbers are never collected, and documents are only reviewed by authorised compliance personnel.
            </p>
          </div>
        </div>

        {/* Footer links */}
        <div className="mt-12 flex flex-col sm:flex-row gap-4 items-center justify-between text-sm">
          <Link href="/trust" className="text-[var(--primary)] font-semibold hover:underline">
            Visit Trust & Safety Center →
          </Link>
          <Link href="/help" className="text-[var(--text-muted)] hover:text-[var(--text)] transition-colors">
            Have questions? Visit Help Center
          </Link>
        </div>
      </div>
    </div>
  );
}
