import type { Metadata } from 'next';
import Link from 'next/link';
import {
  Search,
  ShieldCheck,
  CheckCircle2,
  RotateCcw,
  Sparkles,
  Calendar,
  Handshake,
  Wallet,
  ArrowRight,
  Lock,
  Award,
  Scale,
  FileCheck,
  ChevronDown
} from 'lucide-react';

export const metadata: Metadata = {
  title: 'How It Works — Travel Vehicle Charter Marketplace | GoRentls',
  description:
    'Learn how chartering and listing commercial travel vehicles on GoRentls works in 4 easy steps. Complete guide for tourists, travel agencies, and fleet operators in Hyderabad.',
  alternates: { canonical: 'https://www.gorentls.com/how-it-works' },
};

const RENTER_STEPS = [
  {
    step: '01',
    title: 'Browse & Discover Verified Fleets',
    desc: 'Search 500+ verified cars, bikes, tempo travellers, and tourist buses across Hyderabad and major travel routes. Filter by seating capacity, AC/non-AC, driver option, and commercial permits.',
    icon: Search,
    perks: ['KYC & Permit verified fleets', 'Transparent per-day rates & KM limits', 'Real-time vehicle availability'],
  },
  {
    step: '02',
    title: 'Reserve with 15% Token Advance',
    desc: 'Select your travel dates and book with 100% pricing transparency: zero hidden charges, clear platform token advance via Razorpay, and direct counter balance settlement with the operator.',
    icon: Lock,
    perks: ['No hidden surge charges', 'Advance token booking', 'Instant operator dispatch confirmation'],
  },
  {
    step: '03',
    title: 'Fleet Inspection & Handover',
    desc: 'Meet the verified fleet operator or commercial driver at your departure point. Complete the digital odometer & condition checklist, verify commercial permits, and begin your journey.',
    icon: Handshake,
    perks: ['Documented odometer & fuel checklist', 'Verified commercial driver identity', '24/7 roadside assistance support'],
  },
  {
    step: '04',
    title: 'Trip Completion & Balance Settlement',
    desc: 'Complete your journey and return the vehicle or conclude driver service. Settle any excess KM/hours directly at the operator counter as agreed in the transparent charter contract.',
    icon: RotateCcw,
    perks: ['Direct operator counter settlement', 'Mutual ratings & reviews', 'Fair dispute mediation guarantee'],
  },
];

const OWNER_STEPS = [
  {
    step: '01',
    title: 'List Your Fleet (100% Free)',
    desc: 'Create unlimited vehicle listings with zero upfront cost and 0% listing fee. Set your daily rates, seating capacities, driver options, and KM policies. You keep 100% of your listed earnings.',
    icon: Sparkles,
    perks: ['₹0 listing fee forever', '100% earnings retention', 'Custom charter & route pricing control'],
  },
  {
    step: '02',
    title: 'Manage Fleet Calendar & Bookings',
    desc: 'Use the Availability Command Center to block maintenance dates or charter schedules. Choose instant auto-approval or review tourist charter requests manually within 24 hours.',
    icon: Calendar,
    perks: ['Real-time fleet date blocking', 'Instant booking toggle', 'Clash-free tour scheduling'],
  },
  {
    step: '03',
    title: 'Hand Over to Verified Tourists & Groups',
    desc: 'Connect with verified tourists and corporate groups who have completed KYC identity verification. Complete the mutual digital handover checklist with odometer and permit proof.',
    icon: ShieldCheck,
    perks: ['Mandatory tourist KYC', 'Online token advance commitment', 'Commercial charter damage guidelines'],
  },
  {
    step: '04',
    title: 'Direct Counter Settlement',
    desc: 'Collect your charter balance directly from the customer at counter or vehicle arrival. Online booking token advance is securely accounted for with transparent platform receipts.',
    icon: Wallet,
    perks: ['0% operator commission', 'Direct counter payment collection', 'Automated GST-compliant receipts'],
  },
];

const TRUST_PILLARS = [
  {
    icon: Award,
    title: 'Verified Commercial Fleet Community',
    desc: 'Every fleet operator, driver, and tourist completes identity and transport permit verification before transacting on GoRentls.',
  },
  {
    icon: Lock,
    title: 'Secure Token Advance Safeguard',
    desc: 'Advance booking tokens are processed securely under Indian IT Act Section 79 safe harbor rules with clear receipt tracking.',
  },
  {
    icon: Scale,
    title: '3-Tier Charter Dispute Resolution',
    desc: 'Fair, evidence-based dispute mediation backed by timestamped odometer and handover inspection records within 3 business days.',
  },
  {
    icon: FileCheck,
    title: 'Vehicle & Passenger Compliance',
    desc: 'Rigorous digital condition checklists, commercial tourist permits (All India Tourist Permit/Rent-a-Cab), and fitness certificates protect your journey.',
  },
];

const FAQS = [
  {
    q: 'Who pays the platform fee on GoRentls?',
    a: 'Fleet operators pay 0% listing and 0% commission fees (operators keep 100% of listed rental prices). Customers pay a transparent platform fee at checkout which funds booking verification, KYC verification, dispute mediation, and secure payment processing.',
  },
  {
    q: 'How does the booking token advance and balance settlement work?',
    a: 'To guarantee vehicle dispatch, customers pay a 15% token advance online via Razorpay. The remaining 85% balance plus any state border road taxes or tolls are settled directly with the fleet operator upon vehicle handover or departure.',
  },
  {
    q: 'What happens if a vehicle experiences mechanical issues during a tour?',
    a: 'All listed commercial fleet operators are required to maintain active commercial fitness and roadside assistance. In case of breakdown, the operator is obligated to provide an immediate equivalent replacement vehicle or process a prorated refund.',
  },
  {
    q: 'What documents are required to book or list a travel vehicle?',
    a: 'Tourists and group leaders need a valid Aadhaar or Passport plus a valid Driving License (for self-drive). Fleet operators must provide vehicle RC, commercial fitness certificate, tourist permit, and commercial insurance.',
  },
  {
    q: 'Can I cancel a travel vehicle charter after reserving?',
    a: 'Yes. You can cancel pending bookings before operator dispatch confirmation with zero penalties. Confirmed bookings can be cancelled under the operator’s cancellation policy window.',
  },
];

export default async function HowItWorksPage({
  searchParams,
}: {
  searchParams?: Promise<{ tab?: string }>;
}) {
  const resolvedParams = searchParams ? await searchParams : {};
  const activeTab = resolvedParams?.tab === 'owners' ? 'owners' : 'renters';

  return (
    <main className="min-h-screen bg-surface-base text-text-primary selection:bg-brand-primary/10 selection:text-brand-primary">
      {/* Hero Section */}
      <section className="relative overflow-hidden pt-20 pb-16 md:pt-28 md:pb-24 border-b border-border-subtle bg-gradient-to-b from-surface-subtle/50 to-surface-base">
        <div className="max-w-5xl mx-auto px-4 sm:px-6 lg:px-8 text-center">
          <div className="inline-flex items-center gap-2 bg-brand-primary/10 text-brand-primary text-xs uppercase tracking-widest font-bold px-3.5 py-1.5 rounded-full mb-6 border border-brand-primary/20">
            <Sparkles className="w-3.5 h-3.5" />
            Simple, Safe & Transparent
          </div>
          <h1 className="text-4xl sm:text-6xl font-black font-display tracking-tight text-text-primary leading-[1.15] mb-6">
            How Renting & Earning Works on{' '}
            <span className="text-transparent bg-clip-text bg-gradient-to-r from-indigo-600 via-brand-primary to-violet-600">
              GoRentls
            </span>
          </h1>
          <p className="text-base sm:text-xl text-text-secondary max-w-2xl mx-auto leading-relaxed mb-10">
            Whether you are chartering tempo travellers and tourist buses for a tour or listing your commercial fleet for bookings, our 4-step verified process ensures complete peace of mind.
          </p>

          {/* Interactive Dual Journey Tab Switcher */}
          <div className="inline-flex p-1.5 rounded-2xl bg-surface-raised border border-border-subtle shadow-sm">
            <Link
              href="/how-it-works?tab=renters"
              className={`px-6 py-3 rounded-xl text-sm font-bold transition-all ${
                activeTab === 'renters'
                  ? 'bg-brand-primary text-white shadow-md'
                  : 'text-text-secondary hover:text-text-primary hover:bg-surface-subtle'
              }`}
            >
              For Tourists (Book Vehicles)
            </Link>
            <Link
              href="/how-it-works?tab=owners"
              className={`px-6 py-3 rounded-xl text-sm font-bold transition-all ${
                activeTab === 'owners'
                  ? 'bg-brand-primary text-white shadow-md'
                  : 'text-text-secondary hover:text-text-primary hover:bg-surface-subtle'
              }`}
            >
              For Fleet Operators (List Fleet)
            </Link>
          </div>
        </div>
      </section>

      {/* Renter Journey Section */}
      <section
        id="renters"
        className={`py-16 md:py-24 max-w-7xl mx-auto px-4 sm:px-6 lg:px-8 ${
          activeTab === 'renters' ? 'block' : 'hidden md:block'
        }`}
      >
        <div className="text-center max-w-3xl mx-auto mb-16">
          <span className="text-xs font-bold uppercase tracking-widest text-brand-primary">Tourist Experience</span>
          <h2 className="text-3xl sm:text-4xl font-extrabold font-display tracking-tight text-text-primary mt-2 mb-4">
            Book Travel Vehicles in 4 Easy Steps
          </h2>
          <p className="text-sm sm:text-base text-text-secondary leading-relaxed">
            Charter commercial cars, tempo travellers, tourist buses, and bikes directly from verified operators.
          </p>
        </div>

        <div className="grid grid-cols-1 md:grid-cols-2 lg:grid-cols-4 gap-6">
          {RENTER_STEPS.map((step) => {
            const Icon = step.icon;
            return (
              <div
                key={step.step}
                className="relative rounded-3xl border border-border-subtle bg-surface-subtle/50 p-6 sm:p-8 flex flex-col justify-between hover:border-brand-primary/40 hover:shadow-xl transition-all duration-300 group"
              >
                <div>
                  <div className="flex items-center justify-between mb-6">
                    <div className="w-12 h-12 rounded-2xl bg-brand-primary/10 text-brand-primary flex items-center justify-center font-bold text-lg group-hover:scale-110 group-hover:bg-brand-primary group-hover:text-white transition-all">
                      <Icon className="w-6 h-6" />
                    </div>
                    <span className="text-3xl font-black font-display text-text-muted/40 group-hover:text-brand-primary/30 transition-colors">
                      {step.step}
                    </span>
                  </div>

                  <h3 className="text-lg font-bold font-display text-text-primary mb-3 leading-snug">
                    {step.title}
                  </h3>
                  <p className="text-xs sm:text-sm text-text-secondary leading-relaxed mb-6">
                    {step.desc}
                  </p>
                </div>

                <div className="pt-4 border-t border-border-subtle/60 space-y-2">
                  {step.perks.map((perk, i) => (
                    <div key={i} className="flex items-center gap-2 text-xs font-medium text-text-secondary">
                      <CheckCircle2 className="w-3.5 h-3.5 text-emerald-600 dark:text-emerald-400 shrink-0" />
                      <span>{perk}</span>
                    </div>
                  ))}
                </div>
              </div>
            );
          })}
        </div>

        <div className="mt-12 text-center">
          <Link
            href="/search"
            className="inline-flex items-center gap-2.5 px-8 py-4 rounded-2xl bg-brand-primary text-white font-bold text-sm hover:bg-brand-hover transition-colors shadow-lg shadow-brand-primary/20"
          >
            <span>Browse Travel Vehicles in Hyderabad</span>
            <ArrowRight className="w-4 h-4" />
          </Link>
        </div>
      </section>

      {/* Owner Journey Section */}
      <section
        id="owners"
        className={`py-16 md:py-24 border-t border-border-subtle bg-surface-subtle/30 ${
          activeTab === 'owners' ? 'block' : 'hidden md:block'
        }`}
      >
        <div className="max-w-7xl mx-auto px-4 sm:px-6 lg:px-8">
          <div className="text-center max-w-3xl mx-auto mb-16">
            <span className="text-xs font-bold uppercase tracking-widest text-emerald-600 dark:text-emerald-400">Operator Experience</span>
            <h2 className="text-3xl sm:text-4xl font-extrabold font-display tracking-tight text-text-primary mt-2 mb-4">
              Grow Your Commercial Fleet Bookings
            </h2>
            <p className="text-sm sm:text-base text-text-secondary leading-relaxed">
              0% operator commission, unlimited free listings, and direct counter balance settlement on every charter.
            </p>
          </div>

          <div className="grid grid-cols-1 md:grid-cols-2 lg:grid-cols-4 gap-6">
            {OWNER_STEPS.map((step) => {
              const Icon = step.icon;
              return (
                <div
                  key={step.step}
                  className="relative rounded-3xl border border-border-subtle bg-surface-base p-6 sm:p-8 flex flex-col justify-between hover:border-emerald-500/40 hover:shadow-xl transition-all duration-300 group"
                >
                  <div>
                    <div className="flex items-center justify-between mb-6">
                      <div className="w-12 h-12 rounded-2xl bg-emerald-500/10 text-emerald-600 dark:text-emerald-400 flex items-center justify-center font-bold text-lg group-hover:scale-110 group-hover:bg-emerald-600 group-hover:text-white transition-all">
                        <Icon className="w-6 h-6" />
                      </div>
                      <span className="text-3xl font-black font-display text-text-muted/40 group-hover:text-emerald-500/30 transition-colors">
                        {step.step}
                      </span>
                    </div>

                    <h3 className="text-lg font-bold font-display text-text-primary mb-3 leading-snug">
                      {step.title}
                    </h3>
                    <p className="text-xs sm:text-sm text-text-secondary leading-relaxed mb-6">
                      {step.desc}
                    </p>
                  </div>

                  <div className="pt-4 border-t border-border-subtle/60 space-y-2">
                    {step.perks.map((perk, i) => (
                      <div key={i} className="flex items-center gap-2 text-xs font-medium text-text-secondary">
                        <CheckCircle2 className="w-3.5 h-3.5 text-emerald-600 dark:text-emerald-400 shrink-0" />
                        <span>{perk}</span>
                      </div>
                    ))}
                  </div>
                </div>
              );
            })}
          </div>

          <div className="mt-12 text-center">
            <Link
              href="/owner"
              className="inline-flex items-center gap-2.5 px-8 py-4 rounded-2xl bg-emerald-600 text-white font-bold text-sm hover:bg-emerald-700 transition-colors shadow-lg shadow-emerald-600/20"
            >
              <span>List Your Fleet 100% Free & Estimate Earnings</span>
              <ArrowRight className="w-4 h-4" />
            </Link>
          </div>
        </div>
      </section>

      {/* Trust & Safeguards Section */}
      <section className="py-16 md:py-24 max-w-7xl mx-auto px-4 sm:px-6 lg:px-8 border-t border-border-subtle">
        <div className="text-center max-w-3xl mx-auto mb-16">
          <span className="text-xs font-bold uppercase tracking-widest text-brand-primary">Platform Security</span>
          <h2 className="text-3xl sm:text-4xl font-extrabold font-display tracking-tight text-text-primary mt-2 mb-4">
            Built on Trust, Escrow & Transparency
          </h2>
          <p className="text-sm sm:text-base text-text-secondary leading-relaxed">
            Every transaction is safeguarded by strict legal, technical, and operational guarantees.
          </p>
        </div>

        <div className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-4 gap-6">
          {TRUST_PILLARS.map((pillar, idx) => {
            const Icon = pillar.icon;
            return (
              <div
                key={idx}
                className="p-6 rounded-3xl border border-border-subtle bg-surface-subtle/40 flex flex-col gap-4"
              >
                <div className="w-10 h-10 rounded-xl bg-brand-primary/10 text-brand-primary flex items-center justify-center font-bold">
                  <Icon className="w-5 h-5" />
                </div>
                <h3 className="font-bold text-base text-text-primary">{pillar.title}</h3>
                <p className="text-xs sm:text-sm text-text-secondary leading-relaxed">{pillar.desc}</p>
              </div>
            );
          })}
        </div>

        <div className="mt-10 p-6 rounded-2xl bg-amber-50 dark:bg-amber-950/20 border border-amber-200 dark:border-amber-900/30 flex flex-col sm:flex-row items-center justify-between gap-4">
          <div className="flex items-center gap-3">
            <Lock className="w-5 h-5 text-amber-600 shrink-0" />
            <p className="text-xs sm:text-sm text-amber-900 dark:text-amber-300 font-medium leading-relaxed">
              <strong>Fee Guarantee:</strong> Fleet operators always keep 100% of listed rental earnings with ₹0 commissions. Escrow protection and booking infrastructure are funded by a transparent platform fee paid by tourists at checkout.
            </p>
          </div>
          <Link
            href="/trust"
            className="px-4 py-2 rounded-xl bg-amber-600 text-white text-xs font-bold hover:bg-amber-700 transition whitespace-nowrap shrink-0"
          >
            Visit Trust Center
          </Link>
        </div>
      </section>

      {/* Frequently Asked Questions */}
      <section className="py-16 md:py-24 border-t border-border-subtle bg-surface-subtle/20">
        <div className="max-w-3xl mx-auto px-4 sm:px-6 lg:px-8">
          <div className="text-center mb-12">
            <h2 className="text-3xl font-bold font-display text-text-primary mb-3">
              Frequently Asked Questions
            </h2>
            <p className="text-sm text-text-secondary">
              Everything you need to know about booking and listing travel vehicles on GoRentls.
            </p>
          </div>

          <div className="space-y-4">
            {FAQS.map((faq, idx) => (
              <details
                key={idx}
                className="group rounded-2xl border border-border-subtle bg-surface-base p-6 transition-all duration-200 hover:border-brand-primary/30"
              >
                <summary className="flex cursor-pointer items-center justify-between font-bold text-sm sm:text-base text-text-primary list-none">
                  <span>{faq.q}</span>
                  <ChevronDown className="w-4 h-4 text-text-muted transition-transform duration-200 group-open:rotate-180 shrink-0 ml-4" />
                </summary>
                <div className="pt-4 text-xs sm:text-sm text-text-secondary leading-relaxed border-t border-border-subtle/50 mt-4">
                  {faq.a}
                </div>
              </details>
            ))}
          </div>

          <div className="mt-8 text-center text-xs text-text-muted">
            Have more questions? Visit our{' '}
            <Link href="/help" className="text-brand-primary underline font-medium hover:text-brand-hover">
              Help Center
            </Link>{' '}
            or{' '}
            <Link href="/contact" className="text-brand-primary underline font-medium hover:text-brand-hover">
              Contact Support
            </Link>
            .
          </div>
        </div>
      </section>

      {/* Conversion Footprint CTA Banner */}
      <section className="py-16 md:py-24 max-w-7xl mx-auto px-4 sm:px-6 lg:px-8">
        <div className="rounded-3xl bg-gradient-to-br from-[#4f46e5] via-[#4338ca] to-[#3525cd] p-8 sm:p-14 text-white shadow-2xl relative overflow-hidden text-center">
          <div className="relative z-10 max-w-2xl mx-auto space-y-6">
            <h2 className="text-3xl sm:text-5xl font-black font-display tracking-tight">
              Ready to Experience GoRentls?
            </h2>
            <p className="text-white/80 text-sm sm:text-base leading-relaxed">
              Join hundreds of verified fleet operators and travel agencies in Hyderabad today. Zero listing fees, verified bookings.
            </p>
            <div className="flex flex-col sm:flex-row items-center justify-center gap-4 pt-2">
              <Link
                href="/search"
                className="w-full sm:w-auto px-8 py-3.5 rounded-full bg-white text-[#4f46e5] font-bold text-sm hover:bg-slate-100 transition-colors shadow-lg"
              >
                Browse All Vehicles
              </Link>
              <Link
                href="/owner"
                className="w-full sm:w-auto px-8 py-3.5 rounded-full bg-white/10 hover:bg-white/20 text-white font-bold text-sm border border-white/20 transition-colors"
              >
                List Fleet Free & Earn
              </Link>
            </div>
          </div>
        </div>
      </section>
    </main>
  );
}
