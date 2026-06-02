// LCP-optimized: converted from 'use client' + framer-motion to pure server component
// Reason: motion initial={{ opacity:0 }} was blocking LCP — hero was invisible until JS hydrated
import Link from 'next/link';
import { MapPin, ArrowRight } from 'lucide-react';

export function HeroSection() {
  return (
    <section className="relative min-h-[70vh] flex items-center bg-gradient-to-br from-[#4f46e5]/10 via-[#f8f9ff] to-[#e5eeff]/30 overflow-hidden">
      {/* Blur circle decorations */}
      <div className="absolute top-[-80px] right-[-80px] w-[320px] h-[320px] bg-[#4f46e5]/15 rounded-full blur-3xl pointer-events-none" aria-hidden="true" />
      <div className="absolute bottom-[-60px] left-[-60px] w-[240px] h-[240px] bg-[#6366f1]/10 rounded-full blur-3xl pointer-events-none" aria-hidden="true" />
      <div className="absolute top-1/2 left-1/2 -translate-x-1/2 -translate-y-1/2 w-[500px] h-[500px] bg-[#4f46e5]/5 rounded-full blur-3xl pointer-events-none" aria-hidden="true" />

      <div className="relative z-10 w-full max-w-7xl mx-auto px-4 sm:px-6 lg:px-8 py-20 sm:py-28">
        {/* CSS fade-in instead of framer-motion — LCP element visible immediately on first paint */}
        <div
          className="max-w-2xl animate-[fadeInUp_0.5s_ease-out_both]"
          style={{ animationFillMode: 'both' }}
        >
          <div className="inline-flex items-center gap-2 px-4 py-2 mb-8 rounded-full border border-[#4f46e5]/40 bg-white/70 backdrop-blur-sm text-[#4f46e5] text-sm font-medium shadow-sm">
            <MapPin className="w-3.5 h-3.5 shrink-0" aria-hidden="true" />
            <span>Peer-to-peer rentals · Hyderabad, India</span>
          </div>

          <h1 className="text-display-hero font-bold text-[#0B1C30] mb-6 leading-[1.08] tracking-tight">
            Rent smarter. <span className="text-[#3525cd]">Own less.</span>
          </h1>

          <p className="text-body-lg text-[#0B1C30]/70 max-w-xl mb-10 leading-relaxed">
            Borrow professional gear, tools, and electronics from verified locals — with
            escrow-protected payments and KYC-verified owners.
          </p>

          <div className="flex flex-col sm:flex-row gap-3">
            <Link
              href="/search"
              className="inline-flex items-center justify-center gap-2 px-8 py-3.5 rounded-full bg-[#4f46e5] text-white font-semibold text-base hover:bg-[#3525cd] transition-colors shadow-md hover:shadow-lg active:scale-[0.98]"
            >
              Browse Rentals <ArrowRight className="w-4 h-4" aria-hidden="true" />
            </Link>
          </div>
        </div>
      </div>

      <style>{`
        @keyframes fadeInUp {
          from { opacity: 0; transform: translateY(16px); }
          to   { opacity: 1; transform: translateY(0); }
        }
      `}</style>
    </section>
  );
}
