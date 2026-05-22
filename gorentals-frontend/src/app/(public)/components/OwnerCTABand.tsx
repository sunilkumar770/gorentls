'use client'

import Link from 'next/link'
import { ArrowRight, TrendingUp } from 'lucide-react'

export function OwnerCTABand() {
  return (
    <section className="max-w-7xl mx-auto px-4 sm:px-6 lg:px-8 py-16">
      <div className="relative rounded-3xl bg-gradient-to-br from-[#4f46e5] via-[#4338ca] to-[#3525cd] px-6 sm:px-12 py-12 overflow-hidden">
        {/* Decorative blurs */}
        <div className="absolute top-0 right-0 w-[350px] h-[350px] bg-white/10 rounded-full blur-3xl -translate-y-1/3 translate-x-1/3 pointer-events-none" />
        <div className="absolute bottom-0 left-0 w-[250px] h-[250px] bg-[#6366f1]/30 rounded-full blur-3xl translate-y-1/3 -translate-x-1/3 pointer-events-none" />

        <div className="relative flex flex-col lg:flex-row items-start lg:items-center justify-between gap-10">
          {/* Left: headline + subtitle */}
          <div className="max-w-lg">
            <h2 className="text-headline-lg font-bold text-white leading-tight mb-4">
              Turn your gear into{' '}
              <span className="text-[#a5b4fc]">passive income</span>
            </h2>
            <p className="text-white/80 text-body-md leading-relaxed">
              List your cameras, drones, tools, or vehicles on GoRentals.
              Reach thousands of renters in Hyderabad — earn while you sleep.
            </p>
          </div>

          {/* Right: stat card + CTA */}
          <div className="flex flex-col gap-5 w-full lg:w-auto shrink-0">
            {/* Earnings stat card */}
            <div className="bg-white/15 backdrop-blur-sm border border-white/20 rounded-2xl px-6 py-4 flex items-center gap-4">
              <div className="w-10 h-10 bg-[#F59E0B] rounded-xl flex items-center justify-center shrink-0">
                <TrendingUp className="w-5 h-5 text-white" />
              </div>
              <div>
                <div className="text-white font-bold text-xl">₹15,000+</div>
                <div className="text-white/70 text-xs font-medium">average monthly earnings</div>
              </div>
            </div>

            {/* CTA button */}
            <Link
              href="/owner"
              className="inline-flex items-center justify-center gap-2 px-8 py-3.5 rounded-full bg-white text-[#4f46e5] font-semibold text-base hover:bg-[#f0f0ff] transition-colors shadow-lg hover:shadow-xl active:scale-[0.98]"
            >
              Start earning
              <ArrowRight className="w-4 h-4" />
            </Link>
          </div>
        </div>
      </div>
    </section>
  )
}
