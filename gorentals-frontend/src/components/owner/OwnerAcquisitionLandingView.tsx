'use client';

import React, { useState } from 'react';
import Link from 'next/link';
import {
  ShieldCheck,
  CheckCircle2,
  ArrowRight,
  Lock,
  TrendingUp,
  Sparkles,
  Users,
  ChevronDown,
  Clock,
  HelpCircle,
  Camera,
  Bike,
  Car,
  Disc,
  Smartphone,
  Check,
  Store,
  DollarSign,
  AlertCircle
} from 'lucide-react';
import { Button } from '@/components/ui/Button';
import { Typography } from '@/components/ui/Typography';
import type { Profile } from '@/types';

interface OwnerAcquisitionLandingViewProps {
  user?: Profile | null;
  accountType?: string | null;
  listingCount?: number;
}

interface CategoryConfig {
  name: string;
  min: number;
  max: number;
  val: number;
  icon: React.ComponentType<{ className?: string }>;
}

const CATEGORIES: Record<string, CategoryConfig> = {
  camera: { name: 'Cameras & Drones', min: 300, max: 8000, val: 1500, icon: Camera },
  bike:   { name: 'Bikes & Scooters', min: 150, max: 3500, val: 600,  icon: Bike },
  car:    { name: 'Cars & Vehicles',  min: 1000, max: 15000, val: 2800, icon: Car },
  events: { name: 'Audio & Events',   min: 500, max: 12000, val: 2200, icon: Disc },
  tech:   { name: 'Electronics & VR', min: 250, max: 5000, val: 800,  icon: Smartphone },
};

type CategoryKey = keyof typeof CATEGORIES;

export function OwnerAcquisitionLandingView({
  user,
  accountType,
  listingCount = 0,
}: OwnerAcquisitionLandingViewProps) {
  // Calculator state
  const [activeCat, setActiveCat] = useState<CategoryKey>('camera');
  const [dailyRate, setDailyRate] = useState<number>(CATEGORIES.camera.val);
  const [daysPerMonth, setDaysPerMonth] = useState<number>(10);

  // FAQ accordion state
  const [openFaq, setOpenFaq] = useState<number | null>(0);

  const activeCategoryConfig = CATEGORIES[activeCat];

  const handleCategorySwitch = (catKey: CategoryKey) => {
    setActiveCat(catKey);
    setDailyRate(CATEGORIES[catKey].val);
  };

  const monthlyEarnings = Math.round(dailyRate * daysPerMonth);
  const annualEarnings = Math.round(monthlyEarnings * 12);

  const isRenter = user && accountType === 'RENTER';
  const isZeroListingOwner = user && !isRenter && listingCount === 0;

  const faqs = [
    {
      q: 'What fees does GoRentls charge owners to list and rent out gear?',
      a: 'GoRentls charges owners 0% commission and 0% listing fees. When you list your item for ₹1,200/day, you keep the full ₹1,200/day without any deductions. Renters pay a transparent 5% platform fee at checkout to cover escrow security, dispute mediation, and verified digital contracts.',
    },
    {
      q: 'How am I protected if a renter damages or fails to return my equipment?',
      a: 'Every booking is backed by a mandatory security deposit held in secure platform escrow, 100% government-verified Aadhaar KYC, and a digital time-stamped photo inspection protocol during pickup and return. In the rare event of equipment damage, our dedicated arbitration team mediates claims within 48 hours to compensate you from escrow.',
    },
    {
      q: 'When and how do I receive my rental payouts?',
      a: 'Payouts are triggered automatically upon rental return confirmation and condition inspection. Funds are routed directly into your bank account or UPI VPA within 24 business hours.',
    },
    {
      q: 'Can I block calendar dates when I need my gear for personal use?',
      a: 'Yes! Our built-in Availability Command Center gives you total calendar control. You can block any date ranges, set instant-approval preferences, or review rental requests manually whenever you wish.',
    },
    {
      q: 'Do I need a commercial store or GST registration to list my gear?',
      a: 'No. GoRentls is built for both individual gear owners and established rental stores. Any creator, freelancer, or resident in Hyderabad can monetize idle gear with just a valid Aadhaar or PAN card for KYC.',
    },
  ];

  return (
    <div className="w-full min-h-screen bg-background text-text-primary selection:bg-brand-primary selection:text-white">
      {/* 1. HERO SECTION */}
      <section className="relative overflow-hidden pt-12 pb-20 md:pt-20 md:pb-28 border-b border-border-subtle/60 bg-gradient-to-b from-surface-subtle/50 via-background to-background">
        {/* Glow ambient backgrounds */}
        <div className="absolute top-0 left-1/2 -translate-x-1/2 w-full max-w-7xl h-96 bg-brand-primary/5 blur-3xl rounded-full pointer-events-none -z-10" />
        <div className="absolute top-1/3 right-10 w-80 h-80 bg-indigo-500/5 blur-3xl rounded-full pointer-events-none -z-10" />

        <div className="max-w-7xl mx-auto px-4 sm:px-6 lg:px-8">
          <div className="flex flex-col items-center text-center space-y-6 max-w-3xl mx-auto">
            {/* Value Badge */}
            <div className="inline-flex items-center gap-2 px-4 py-1.5 rounded-full bg-brand-primary/10 border border-brand-primary/25 text-brand-primary text-xs sm:text-sm font-bold tracking-wide animate-in fade-in slide-in-from-top-2 duration-300">
              <Sparkles className="w-4 h-4" />
              <span>0% Commission • 100% Verified Renters • ₹50k Damage Protection</span>
            </div>

            {/* Main Headline */}
            <Typography
              variant="h1"
              className="text-3xl sm:text-5xl lg:text-6xl font-extrabold tracking-tight text-text-primary leading-[1.12]"
            >
              Turn Your Idle Gear Into{' '}
              <span className="bg-gradient-to-r from-brand-primary via-indigo-600 to-violet-600 bg-clip-text text-transparent">
                Recurring Monthly Income
              </span>
            </Typography>

            {/* Subtitle */}
            <p className="text-base sm:text-xl text-text-secondary max-w-2xl leading-relaxed">
              Earn recurring income by renting out your unused electronics, cameras, vehicles, and equipment with 0% owner commission and full verified protection in Hyderabad.
            </p>

            {/* Smart Action Buttons */}
            <div className="flex flex-col sm:flex-row items-center gap-3 w-full sm:w-auto pt-2">
              {!user ? (
                <>
                  <Button
                    asChild
                    variant="primary"
                    size="lg"
                    className="w-full sm:w-auto px-8 py-4 rounded-full font-bold shadow-lg shadow-brand-primary/20 hover:shadow-brand-primary/30 transition-all text-base min-h-[48px]"
                  >
                    <Link href="/signup?role=OWNER">
                      Sign Up as Verified Owner
                      <ArrowRight className="w-5 h-5 ml-2 inline" />
                    </Link>
                  </Button>
                  <Button
                    asChild
                    variant="outline"
                    size="lg"
                    className="w-full sm:w-auto px-8 py-4 rounded-full font-semibold border-border-subtle hover:bg-surface-raised transition-all text-base min-h-[48px]"
                  >
                    <Link href="/login?redirect=/create-listing">
                      Sign In to Your Store
                    </Link>
                  </Button>
                </>
              ) : isRenter ? (
                <Button
                  asChild
                  variant="primary"
                  size="lg"
                  className="w-full sm:w-auto px-10 py-4 rounded-full font-bold shadow-lg shadow-brand-primary/20 hover:shadow-brand-primary/30 transition-all text-base min-h-[48px]"
                >
                  <Link href="/create-listing">
                    Upgrade to Owner & List Gear
                    <ArrowRight className="w-5 h-5 ml-2 inline" />
                  </Link>
                </Button>
              ) : (
                <Button
                  asChild
                  variant="primary"
                  size="lg"
                  className="w-full sm:w-auto px-10 py-4 rounded-full font-bold shadow-lg shadow-brand-primary/20 hover:shadow-brand-primary/30 transition-all text-base min-h-[48px]"
                >
                  <Link href="/create-listing">
                    + Add Your First Gear Listing
                    <ArrowRight className="w-5 h-5 ml-2 inline" />
                  </Link>
                </Button>
              )}
            </div>

            {/* Quick Trust Highlights */}
            <div className="grid grid-cols-2 md:grid-cols-4 gap-4 w-full pt-8 border-t border-border-subtle/50 text-left">
              <div className="p-4 rounded-2xl bg-surface-base border border-border-subtle/80 flex flex-col">
                <span className="text-2xl font-black text-brand-primary">0%</span>
                <span className="text-xs font-bold text-text-primary mt-1">Owner Fee</span>
                <span className="text-xs text-text-muted">Keep 100% of listed price</span>
              </div>
              <div className="p-4 rounded-2xl bg-surface-base border border-border-subtle/80 flex flex-col">
                <span className="text-2xl font-black text-emerald-600 dark:text-emerald-400">100%</span>
                <span className="text-xs font-bold text-text-primary mt-1">Aadhaar KYC</span>
                <span className="text-xs text-text-muted">Vetted, verified renters</span>
              </div>
              <div className="p-4 rounded-2xl bg-surface-base border border-border-subtle/80 flex flex-col">
                <span className="text-2xl font-black text-indigo-600 dark:text-indigo-400">₹50,000</span>
                <span className="text-xs font-bold text-text-primary mt-1">Escrow Deposit</span>
                <span className="text-xs text-text-muted">Held before every handover</span>
              </div>
              <div className="p-4 rounded-2xl bg-surface-base border border-border-subtle/80 flex flex-col">
                <span className="text-2xl font-black text-amber-600 dark:text-amber-400">24 Hours</span>
                <span className="text-xs font-bold text-text-primary mt-1">Auto Payouts</span>
                <span className="text-xs text-text-muted">Direct to UPI or Bank</span>
              </div>
            </div>
          </div>
        </div>
      </section>

      {/* 2. INTERACTIVE EARNINGS CALCULATOR */}
      <section className="py-16 md:py-24 max-w-7xl mx-auto px-4 sm:px-6 lg:px-8">
        <div className="bg-gradient-to-br from-indigo-900 via-brand-primary to-slate-900 rounded-3xl p-6 sm:p-10 lg:p-14 text-white shadow-2xl relative overflow-hidden">
          {/* Background circles */}
          <div className="absolute top-0 right-0 w-96 h-96 bg-white/5 rounded-full blur-3xl pointer-events-none" />
          <div className="absolute bottom-0 left-0 w-72 h-72 bg-indigo-500/10 rounded-full blur-2xl pointer-events-none" />

          <div className="relative z-10 grid grid-cols-1 lg:grid-cols-12 gap-10 items-center">
            {/* Left Column: Calculator Controls */}
            <div className="lg:col-span-7 space-y-8">
              <div>
                <div className="inline-flex items-center gap-2 px-3 py-1 rounded-full bg-white/10 text-white text-xs font-bold uppercase tracking-wider mb-3">
                  <TrendingUp className="w-3.5 h-3.5 text-amber-300" />
                  <span>0% Commission Calculator</span>
                </div>
                <Typography variant="h2" className="text-2xl sm:text-4xl font-extrabold text-white tracking-tight">
                  Calculate Your Rental Potential
                </Typography>
                <p className="text-white/80 text-sm sm:text-base mt-2">
                  Select your gear category, adjust your daily rental rate, and see how much recurring income you earn every month.
                </p>
              </div>

              {/* Category Pills */}
              <div className="space-y-2">
                <label className="text-xs font-bold uppercase tracking-wider text-white/70">
                  Select Gear Category
                </label>
                <div className="grid grid-cols-2 sm:grid-cols-3 gap-2">
                  {(Object.keys(CATEGORIES) as CategoryKey[]).map((catKey) => {
                    const item = CATEGORIES[catKey];
                    const Icon = item.icon;
                    const isActive = activeCat === catKey;
                    return (
                      <button
                        key={catKey}
                        onClick={() => handleCategorySwitch(catKey)}
                        className={`flex items-center gap-2.5 px-3.5 py-3 rounded-2xl text-xs sm:text-sm font-bold transition-all ${
                          isActive
                            ? 'bg-white text-brand-primary shadow-md scale-[1.02]'
                            : 'bg-white/10 text-white hover:bg-white/15 border border-white/10'
                        }`}
                      >
                        <Icon className="w-4 h-4 shrink-0" />
                        <span className="truncate">{item.name}</span>
                      </button>
                    );
                  })}
                </div>
              </div>

              {/* Sliders */}
              <div className="space-y-6 bg-white/5 border border-white/10 p-6 rounded-2xl backdrop-blur-sm">
                {/* Daily Rate Slider */}
                <div className="space-y-2">
                  <div className="flex justify-between items-center text-sm font-semibold">
                    <span className="text-white/80">Daily Rental Rate:</span>
                    <span className="text-xl font-extrabold text-white">
                      ₹{'\u00A0'}{dailyRate.toLocaleString('en-IN')}
                    </span>
                  </div>
                  <input
                    type="range"
                    min={activeCategoryConfig.min}
                    max={activeCategoryConfig.max}
                    step={50}
                    value={dailyRate}
                    onChange={(e) => setDailyRate(Number(e.target.value))}
                    className="w-full h-2 bg-white/20 rounded-lg appearance-none cursor-pointer accent-white"
                  />
                  <div className="flex justify-between text-xs text-white/60">
                    <span>Min: ₹{'\u00A0'}{activeCategoryConfig.min.toLocaleString('en-IN')}</span>
                    <span>Max: ₹{'\u00A0'}{activeCategoryConfig.max.toLocaleString('en-IN')}</span>
                  </div>
                </div>

                {/* Days Rented Slider */}
                <div className="space-y-2">
                  <div className="flex justify-between items-center text-sm font-semibold">
                    <span className="text-white/80">Rental Days Per Month:</span>
                    <span className="text-xl font-extrabold text-white">
                      {daysPerMonth} days
                    </span>
                  </div>
                  <input
                    type="range"
                    min={1}
                    max={30}
                    step={1}
                    value={daysPerMonth}
                    onChange={(e) => setDaysPerMonth(Number(e.target.value))}
                    className="w-full h-2 bg-white/20 rounded-lg appearance-none cursor-pointer accent-white"
                  />
                  <div className="flex justify-between text-xs text-white/60">
                    <span>1 day / month</span>
                    <span>Full month (30 days)</span>
                  </div>
                </div>
              </div>
            </div>

            {/* Right Column: Earnings Summary Card */}
            <div className="lg:col-span-5 bg-white/10 backdrop-blur-md border border-white/20 rounded-3xl p-6 sm:p-8 flex flex-col justify-between space-y-6 shadow-2xl">
              <div>
                <span className="text-xs font-bold uppercase tracking-wider text-amber-300">
                  Estimated Take-Home Payout
                </span>
                <div className="mt-2 flex items-baseline gap-2">
                  <span className="text-4xl sm:text-5xl font-black tracking-tight text-white">
                    ₹{'\u00A0'}{monthlyEarnings.toLocaleString('en-IN')}
                  </span>
                  <span className="text-white/70 text-sm font-medium">/ month</span>
                </div>
                <p className="text-xs text-white/70 mt-1">
                  Projected annual earnings: <strong className="text-white">₹{'\u00A0'}{annualEarnings.toLocaleString('en-IN')}</strong>
                </p>
              </div>

              {/* Transparent Fee Breakdown Table */}
              <div className="space-y-3 bg-black/20 border border-white/10 rounded-2xl p-4 text-xs">
                <div className="flex justify-between text-white/80">
                  <span>Gross Rental Price ({daysPerMonth} days)</span>
                  <span className="font-bold text-white">₹{'\u00A0'}{monthlyEarnings.toLocaleString('en-IN')}</span>
                </div>
                <div className="flex justify-between text-emerald-300">
                  <span>Owner Platform Fee (0%)</span>
                  <span className="font-bold">₹{'\u00A0'}0</span>
                </div>
                <div className="flex justify-between text-emerald-300">
                  <span>Listing & Store Fee</span>
                  <span className="font-bold">₹{'\u00A0'}0</span>
                </div>
                <div className="border-t border-white/15 pt-2 flex justify-between text-sm font-bold text-white">
                  <span>Your Net Payout (100%)</span>
                  <span className="text-amber-300 text-base">₹{'\u00A0'}{monthlyEarnings.toLocaleString('en-IN')}</span>
                </div>
              </div>

              <div className="rounded-xl bg-white/5 p-3 text-xs text-white/70 leading-relaxed">
                ℹ️ Renters pay a transparent 5% platform fee at checkout to fund secure escrow storage and dispute protection. You keep 100% of your listed daily rate.
              </div>

              <Button
                asChild
                variant="primary"
                size="lg"
                className="w-full bg-white hover:bg-slate-100 text-brand-primary font-bold rounded-full py-4 text-base shadow-xl min-h-[48px]"
              >
                <Link href={user ? '/create-listing' : '/signup?role=OWNER'}>
                  {user ? 'List Gear at This Rate' : 'Start Earning Today'}
                  <ArrowRight className="w-5 h-5 ml-2 inline" />
                </Link>
              </Button>
            </div>
          </div>
        </div>
      </section>

      {/* 3. VERIFIED OWNER TRUST & DAMAGE GUARANTEES */}
      <section className="py-16 md:py-24 bg-surface-subtle border-y border-border-subtle/70">
        <div className="max-w-7xl mx-auto px-4 sm:px-6 lg:px-8">
          <div className="text-center max-w-3xl mx-auto mb-16 space-y-3">
            <span className="text-xs font-bold uppercase tracking-widest text-brand-primary">
              Security & Peace of Mind
            </span>
            <Typography variant="h2" className="text-2xl sm:text-4xl font-extrabold text-text-primary tracking-tight">
              Rent Out With Total Confidence
            </Typography>
            <p className="text-text-secondary text-base">
              Every rental on GoRentls is protected by institutional-grade safety protocols, verified identities, and financial escrows.
            </p>
          </div>

          <div className="grid grid-cols-1 md:grid-cols-2 lg:grid-cols-4 gap-6">
            {/* Guarantee 1 */}
            <div className="bg-surface-base border border-border-subtle rounded-3xl p-6 flex flex-col space-y-4 hover:shadow-md transition-shadow">
              <div className="w-12 h-12 rounded-2xl bg-indigo-50 dark:bg-indigo-950/40 text-brand-primary flex items-center justify-center">
                <Lock className="w-6 h-6" />
              </div>
              <Typography variant="h4" className="text-lg font-bold text-text-primary">
                Escrow Security Deposit
              </Typography>
              <p className="text-xs sm:text-sm text-text-secondary leading-relaxed flex-1">
                Every renter booking holds a mandatory security deposit in platform escrow until safe inspection and return are confirmed.
              </p>
              <span className="text-xs font-semibold text-brand-primary flex items-center gap-1">
                <Check className="w-3.5 h-3.5" /> 100% Upfront Escrow
              </span>
            </div>

            {/* Guarantee 2 */}
            <div className="bg-surface-base border border-border-subtle rounded-3xl p-6 flex flex-col space-y-4 hover:shadow-md transition-shadow">
              <div className="w-12 h-12 rounded-2xl bg-emerald-50 dark:bg-emerald-950/40 text-emerald-600 dark:text-emerald-400 flex items-center justify-center">
                <ShieldCheck className="w-6 h-6" />
              </div>
              <Typography variant="h4" className="text-lg font-bold text-text-primary">
                Aadhaar KYC Verification
              </Typography>
              <p className="text-xs sm:text-sm text-text-secondary leading-relaxed flex-1">
                No anonymous accounts. Every prospective renter must submit government ID (Aadhaar/PAN) and pass automated verification.
              </p>
              <span className="text-xs font-semibold text-emerald-600 dark:text-emerald-400 flex items-center gap-1">
                <Check className="w-3.5 h-3.5" /> Verified Identity Only
              </span>
            </div>

            {/* Guarantee 3 */}
            <div className="bg-surface-base border border-border-subtle rounded-3xl p-6 flex flex-col space-y-4 hover:shadow-md transition-shadow">
              <div className="w-12 h-12 rounded-2xl bg-amber-50 dark:bg-amber-950/40 text-amber-600 dark:text-amber-400 flex items-center justify-center">
                <Camera className="w-6 h-6" />
              </div>
              <Typography variant="h4" className="text-lg font-bold text-text-primary">
                Digital Inspection Protocol
              </Typography>
              <p className="text-xs sm:text-sm text-text-secondary leading-relaxed flex-1">
                Timestamped photo documentation during pickup and return creates legally enforceable evidence against pre-existing claims.
              </p>
              <span className="text-xs font-semibold text-amber-600 dark:text-amber-400 flex items-center gap-1">
                <Check className="w-3.5 h-3.5" /> Timestamped Handover
              </span>
            </div>

            {/* Guarantee 4 */}
            <div className="bg-surface-base border border-border-subtle rounded-3xl p-6 flex flex-col space-y-4 hover:shadow-md transition-shadow">
              <div className="w-12 h-12 rounded-2xl bg-violet-50 dark:bg-violet-950/40 text-violet-600 dark:text-violet-400 flex items-center justify-center">
                <Clock className="w-6 h-6" />
              </div>
              <Typography variant="h4" className="text-lg font-bold text-text-primary">
                48h Dispute Mediation
              </Typography>
              <p className="text-xs sm:text-sm text-text-secondary leading-relaxed flex-1">
                In the rare event of equipment damage, our internal dispute desk steps in within 48 hours to adjudicate and disburse escrow funds.
              </p>
              <span className="text-xs font-semibold text-violet-600 dark:text-violet-400 flex items-center gap-1">
                <Check className="w-3.5 h-3.5" /> Fast Escrow Claim
              </span>
            </div>
          </div>
        </div>
      </section>

      {/* 4. 4-STEP ONBOARDING ROADMAP */}
      <section className="py-16 md:py-24 max-w-7xl mx-auto px-4 sm:px-6 lg:px-8">
        <div className="text-center max-w-3xl mx-auto mb-16 space-y-3">
          <span className="text-xs font-bold uppercase tracking-widest text-brand-primary">
            How It Works
          </span>
          <Typography variant="h2" className="text-2xl sm:text-4xl font-extrabold text-text-primary tracking-tight">
            From Spare Gear to Recurring Income in 4 Steps
          </Typography>
          <p className="text-text-secondary text-base">
            Listing your equipment takes less than 5 minutes. Here is how your gear generates income on GoRentls.
          </p>
        </div>

        <div className="grid grid-cols-1 md:grid-cols-2 lg:grid-cols-4 gap-8 relative">
          {/* Step 1 */}
          <div className="flex flex-col space-y-4 relative">
            <div className="w-14 h-14 rounded-2xl bg-brand-primary/10 border-2 border-brand-primary/30 text-brand-primary flex items-center justify-center font-black text-xl">
              01
            </div>
            <Typography variant="h4" className="text-lg font-bold text-text-primary">
              Create Your Store Profile
            </Typography>
            <p className="text-xs sm:text-sm text-text-secondary leading-relaxed">
              Sign up, choose your store name, and set up your pickup address and contact details in Hyderabad.
            </p>
          </div>

          {/* Step 2 */}
          <div className="flex flex-col space-y-4 relative">
            <div className="w-14 h-14 rounded-2xl bg-indigo-500/10 border-2 border-indigo-500/30 text-indigo-600 dark:text-indigo-400 flex items-center justify-center font-black text-xl">
              02
            </div>
            <Typography variant="h4" className="text-lg font-bold text-text-primary">
              Complete Fast KYC
            </Typography>
            <p className="text-xs sm:text-sm text-text-secondary leading-relaxed">
              Upload your Aadhaar or PAN card. Our team reviews and approves your owner verification within 12–24 hours.
            </p>
          </div>

          {/* Step 3 */}
          <div className="flex flex-col space-y-4 relative">
            <div className="w-14 h-14 rounded-2xl bg-amber-500/10 border-2 border-amber-500/30 text-amber-600 dark:text-amber-400 flex items-center justify-center font-black text-xl">
              03
            </div>
            <Typography variant="h4" className="text-lg font-bold text-text-primary">
              List Gear & Set Availability
            </Typography>
            <p className="text-xs sm:text-sm text-text-secondary leading-relaxed">
              Snap photos, set your daily price, and manage your calendar in our interactive Availability Command Center.
            </p>
          </div>

          {/* Step 4 */}
          <div className="flex flex-col space-y-4 relative">
            <div className="w-14 h-14 rounded-2xl bg-emerald-500/10 border-2 border-emerald-500/30 text-emerald-600 dark:text-emerald-400 flex items-center justify-center font-black text-xl">
              04
            </div>
            <Typography variant="h4" className="text-lg font-bold text-text-primary">
              Hand Over & Get Paid
            </Typography>
            <p className="text-xs sm:text-sm text-text-secondary leading-relaxed">
              Meet the verified renter, complete the digital inspection, and receive automatic bank or UPI escrow payouts.
            </p>
          </div>
        </div>
      </section>

      {/* 5. HIGH-INTENT OWNER FAQ ACCORDION */}
      <section className="py-16 md:py-24 bg-surface-subtle border-t border-border-subtle">
        <div className="max-w-4xl mx-auto px-4 sm:px-6 lg:px-8">
          <div className="text-center mb-14 space-y-3">
            <span className="text-xs font-bold uppercase tracking-widest text-brand-primary">
              Frequently Asked Questions
            </span>
            <Typography variant="h2" className="text-2xl sm:text-4xl font-extrabold text-text-primary tracking-tight">
              Everything Owners Want to Know
            </Typography>
            <p className="text-text-secondary text-base">
              Clear answers to the most common questions about listing, commission, safety, and payouts.
            </p>
          </div>

          <div className="space-y-4">
            {faqs.map((faq, idx) => {
              const isOpen = openFaq === idx;
              return (
                <div
                  key={idx}
                  className="bg-surface-base border border-border-subtle rounded-2xl overflow-hidden transition-colors"
                >
                  <button
                    onClick={() => setOpenFaq(isOpen ? null : idx)}
                    className="w-full flex items-center justify-between p-5 text-left font-bold text-text-primary hover:text-brand-primary transition-colors focus:outline-none"
                    aria-expanded={isOpen}
                  >
                    <span className="text-base sm:text-lg pr-4">{faq.q}</span>
                    <ChevronDown
                      className={`w-5 h-5 text-text-muted shrink-0 transition-transform duration-200 ${
                        isOpen ? 'rotate-180 text-brand-primary' : ''
                      }`}
                    />
                  </button>
                  {isOpen && (
                    <div className="px-5 pb-5 pt-1 text-sm sm:text-base text-text-secondary leading-relaxed border-t border-border-subtle/50">
                      {faq.a}
                    </div>
                  )}
                </div>
              );
            })}
          </div>
        </div>
      </section>

      {/* 6. BOTTOM CONVERSION CTA BANNER */}
      <section className="py-16 md:py-20 max-w-7xl mx-auto px-4 sm:px-6 lg:px-8">
        <div className="rounded-3xl bg-gradient-to-r from-brand-primary via-indigo-600 to-violet-700 px-6 sm:px-12 py-12 text-white text-center shadow-xl space-y-6">
          <Typography variant="h2" className="text-2xl sm:text-4xl font-extrabold tracking-tight text-white">
            Ready to Monetize Your Idle Gear?
          </Typography>
          <p className="text-white/80 max-w-2xl mx-auto text-sm sm:text-base leading-relaxed">
            Join hundreds of verified owners across Hyderabad earning passive income every month with 0% commission and complete escrow protection.
          </p>
          <div className="pt-2 flex flex-col sm:flex-row items-center justify-center gap-3">
            <Button
              asChild
              variant="primary"
              size="lg"
              className="w-full sm:w-auto px-8 py-4 rounded-full bg-white hover:bg-slate-100 text-brand-primary font-bold shadow-lg text-base min-h-[48px]"
            >
              <Link href={user ? '/create-listing' : '/signup?role=OWNER'}>
                {user ? '+ Add a Gear Listing' : 'List Your Gear 100% Free'}
                <ArrowRight className="w-5 h-5 ml-2 inline" />
              </Link>
            </Button>
            <Button
              asChild
              variant="outline"
              size="lg"
              className="w-full sm:w-auto px-8 py-4 rounded-full border-white/30 text-white hover:bg-white/10 font-semibold text-base min-h-[48px]"
            >
              <Link href="/trust">
                Review Trust & Safety Policy
              </Link>
            </Button>
          </div>
        </div>
      </section>
    </div>
  );
}
