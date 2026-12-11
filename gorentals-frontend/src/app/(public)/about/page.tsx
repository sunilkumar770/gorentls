import Link from 'next/link';
import { Shield, Sparkles, MapPin, Users } from 'lucide-react';

export const metadata = {
  title: 'About Us — Travel Vehicle & Tourist Fleet Marketplace',
  description: 'GoRentls is a dedicated travel-vehicle marketplace connecting verified travel agencies, fleet operators, and tourists across India.',
  alternates: { canonical: 'https://www.gorentls.com/about' },
};

export default async function AboutPage() {
  return (
    <div className="min-h-dvh bg-[var(--bg)] pt-10 pb-24">
      <div className="max-w-4xl mx-auto px-4 sm:px-6 lg:px-8 w-full">
        {/* Header */}
        <div className="mb-12 pb-8 border-b border-[var(--border)] text-center">
          <p className="text-xs font-bold uppercase tracking-[0.3em] text-[var(--primary)] mb-3">Our Story</p>
          <h1 className="text-4xl md:text-5xl font-display font-bold tracking-tight text-[var(--text)] leading-tight mb-4">
            About <span className="text-[var(--primary)]">GoRentls</span>
          </h1>
          <p className="text-[var(--text-muted)] text-base font-medium max-w-xl mx-auto">
            Connecting travelers and corporate groups directly with KYC-verified travel agencies and commercial fleet operators.
          </p>
        </div>

        {/* Marketplace Pillars */}
        <div className="grid grid-cols-2 md:grid-cols-4 gap-4 mb-12">
          <div className="bg-[var(--bg-card)] rounded-[var(--r-xl)] border border-[var(--border)] p-6 text-center shadow-sm">
            <p className="text-lg font-bold font-display text-[var(--primary)]">KYC-Verified</p>
            <p className="text-xs font-extrabold text-[var(--text-muted)] uppercase tracking-wider mt-1">Fleet Operators</p>
          </div>
          <div className="bg-[var(--bg-card)] rounded-[var(--r-xl)] border border-[var(--border)] p-6 text-center shadow-sm">
            <p className="text-lg font-bold font-display text-[var(--primary)]">0% Commission</p>
            <p className="text-xs font-extrabold text-[var(--text-muted)] uppercase tracking-wider mt-1">For Operators</p>
          </div>
          <div className="bg-[var(--bg-card)] rounded-[var(--r-xl)] border border-[var(--border)] p-6 text-center shadow-sm">
            <p className="text-lg font-bold font-display text-[var(--primary)]">Token Secured</p>
            <p className="text-xs font-extrabold text-[var(--text-muted)] uppercase tracking-wider mt-1">Razorpay Checkout</p>
          </div>
          <div className="bg-[var(--bg-card)] rounded-[var(--r-xl)] border border-[var(--border)] p-6 text-center shadow-sm">
            <p className="text-lg font-bold font-display text-emerald-600 dark:text-emerald-400">Direct Balance</p>
            <p className="text-xs font-extrabold text-[var(--text-muted)] uppercase tracking-wider mt-1">Counter Settlement</p>
          </div>
        </div>

        {/* Content grid */}
        <div className="space-y-12">
          {/* Vision card */}
          <div className="bg-[var(--bg-card)] rounded-[var(--r-xl)] border border-[var(--border)] shadow-card p-8 md:p-10">
            <h2 className="text-2xl font-display font-bold text-[var(--text)] mb-4 flex items-center gap-2.5">
              <Sparkles className="w-6 h-6 text-[var(--primary)]" />
              The Vision
            </h2>
            <p className="text-[var(--text-muted)] leading-relaxed text-sm mb-4">
              GoRentls is built on a clear objective: <strong>seamless, reliable travel fleet chartering</strong>. We connect verified travel agencies, coach operators, and commercial fleet owners directly with tourists, corporate groups, and family travelers across India.
            </p>
            <p className="text-[var(--text-muted)] leading-relaxed text-sm">
              Starting in <strong>Hyderabad</strong> and expanding across major Indian tourist corridors, we provide verified commercial vehicles with tourist permits, clear charter terms, and token-secured booking reservations.
            </p>
          </div>

          {/* Founder and HQ details */}
          <div className="grid grid-cols-1 md:grid-cols-2 gap-8">
            <div className="bg-[var(--bg-card)] rounded-[var(--r-xl)] border border-[var(--border)] shadow-card p-8 flex flex-col justify-between">
              <div>
                <h3 className="text-xl font-display font-bold text-[var(--text)] mb-3 flex items-center gap-2.5">
                  <Users className="w-5 h-5 text-[var(--primary)]" />
                  Our Founder
                </h3>
                <p className="text-[var(--text-muted)] leading-relaxed text-sm mb-4">
                  GoRentls was founded by <strong>Sunil</strong>, a solo entrepreneur driven by the mission to modernize travel vehicle rentals, group tour transportation, and tourist fleet operations across India with transparent, direct commercial settlement.
                </p>
              </div>
              <div className="pt-4 border-t border-[var(--border)] mt-4">
                <span className="text-xs font-semibold text-[var(--primary)] uppercase tracking-wider">Sunil · Solo Founder</span>
              </div>
            </div>

            <div className="bg-[var(--bg-card)] rounded-[var(--r-xl)] border border-[var(--border)] shadow-card p-8 flex flex-col justify-between">
              <div>
                <h3 className="text-xl font-display font-bold text-[var(--text)] mb-3 flex items-center gap-2.5">
                  <MapPin className="w-5 h-5 text-[var(--primary)]" />
                  Hyderabad HQ
                </h3>
                <p className="text-[var(--text-muted)] leading-relaxed text-sm mb-4">
                  We are proudly headquartered in Hyderabad, Telangana, serving active rental clusters across Gachibowli, Madhapur, Jubilee Hills, and Secunderabad.
                </p>
              </div>
              <div className="pt-4 border-t border-[var(--border)] mt-4">
                <span className="text-xs font-semibold text-[var(--text-muted)]">Telangana, India</span>
              </div>
            </div>
          </div>

          {/* Trust and Safety focus */}
          <div className="bg-[var(--bg-card)] rounded-[var(--r-xl)] border border-[var(--border)] shadow-card p-8 md:p-10">
            <h2 className="text-2xl font-display font-bold text-[var(--text)] mb-4 flex items-center gap-2.5">
              <Shield className="w-6 h-6 text-[var(--primary)]" />
              Trust is Our Currency
            </h2>
            <p className="text-[var(--text-muted)] leading-relaxed text-sm mb-4">
              A travel-vehicle marketplace is only as strong as its safety protocols. That is why GoRentls enforces mandatory KYC verification for all fleet operators, secures reservations with an advance booking token via Razorpay, and offers structured handover and damage mediation guidelines.
            </p>
            <p className="text-[var(--text-muted)] leading-relaxed text-sm">
              Whether you are chartering a 26-seater luxury Tempo Traveller for a group pilgrimage or renting an SUV for a scenic road trip, we have built the rails to guarantee vehicle availability and direct commercial trust.
            </p>
          </div>
        </div>

        {/* JSON-LD Structured Data Schema */}
        <script
          type="application/ld+json"
          dangerouslySetInnerHTML={{
            __html: JSON.stringify({
              '@context': 'https://schema.org',
              '@type': 'AboutPage',
              name: 'About GoRentls',
              url: 'https://www.gorentls.com/about',
              description: 'GoRentls is a dedicated travel vehicle and fleet marketplace in India enabling users to rent cars, bikes, tempo travellers, and tourist coaches directly from verified travel agencies.',
              mainEntity: {
                '@type': 'Organization',
                name: 'GoRentls',
                url: 'https://www.gorentls.com',
                logo: 'https://www.gorentls.com/logo.png',
                foundingDate: '2026',
                founder: {
                  '@type': 'Person',
                  name: 'Sunil',
                },
                address: {
                  '@type': 'PostalAddress',
                  addressLocality: 'Hyderabad',
                  addressRegion: 'Telangana',
                  addressCountry: 'IN',
                },
              },
            }),
          }}
        />

        {/* CTA and Internal Links */}
        <div className="mt-12 flex flex-col sm:flex-row gap-4 items-center justify-between text-sm pt-6 border-t border-[var(--border)]">
          <div className="flex flex-wrap gap-4 items-center">
            <Link href="/search" className="text-[var(--primary)] font-semibold hover:underline">
              Browse Travel Vehicles →
            </Link>
            <Link href="/stores" className="text-[var(--primary)] font-semibold hover:underline">
              Explore Stores →
            </Link>
            <Link href="/terms" className="text-[var(--text-muted)] hover:text-[var(--text)] transition-colors">
              Terms & Safety Policies
            </Link>
          </div>
          <Link href="/help" className="text-[var(--text-muted)] hover:text-[var(--text)] transition-colors">
            Visit Help Center
          </Link>
        </div>
      </div>
    </div>
  );
}
