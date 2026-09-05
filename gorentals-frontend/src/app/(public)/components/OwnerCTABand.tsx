'use client'

import React, { useState } from 'react'
import Link from 'next/link'
import { ArrowRight, TrendingUp, Camera, Bike, Car, Disc } from 'lucide-react'

const CATEGORY_DEFAULTS = {
  camera: { name: 'Camera', min: 200, max: 5000, val: 1200, icon: Camera },
  bike:   { name: 'Bike',   min: 100, max: 3000, val: 600,  icon: Bike },
  car:    { name: 'Car',    min: 800, max: 10000, val: 2500, icon: Car },
  events: { name: 'Events', min: 500, max: 15000, val: 3000, icon: Disc },
}

type CatKey = 'camera' | 'bike' | 'car' | 'events';

export function OwnerCTABand() {
  const [activeCat, setActiveCat] = useState<CatKey>('camera')
  const [rate, setRate] = useState<number>(CATEGORY_DEFAULTS.camera.val)
  const [days, setDays] = useState<number>(10)

  const config = CATEGORY_DEFAULTS[activeCat]

  const handleCatChange = (cat: CatKey) => {
    setActiveCat(cat)
    setRate(CATEGORY_DEFAULTS[cat].val)
  }

  // Potential monthly income: daily rate * days (owners keep 100% of rental price)
  const calculatedIncome = Math.round(rate * days)

  return (
    <section className="max-w-7xl mx-auto px-4 sm:px-6 lg:px-8 py-16">
      <div className="relative rounded-3xl bg-gradient-to-br from-[#4f46e5] via-[#4338ca] to-[#3525cd] px-6 sm:px-12 py-12 overflow-hidden shadow-xl">
        {/* Decorative blurs */}
        <div className="absolute top-0 right-0 w-[350px] h-[350px] bg-white/10 rounded-full blur-3xl -translate-y-1/3 translate-x-1/3 pointer-events-none" />
        <div className="absolute bottom-0 left-0 w-[250px] h-[250px] bg-[#6366f1]/30 rounded-full blur-3xl translate-y-1/3 -translate-x-1/3 pointer-events-none" />

        <div className="relative flex flex-col lg:flex-row items-start lg:items-center justify-between gap-10">
          {/* Left: headline + subtitle */}
          <div className="max-w-lg space-y-6">
            <h2 className="text-headline-lg font-bold text-white leading-tight">
              Turn your gear into{' '}
              <span className="text-[#a5b4fc]">passive income</span>
            </h2>
            <p className="text-white/80 text-body-md leading-relaxed">
              List your cameras, drones, tools, or vehicles on GoRentls.
              Reach verified renters in Hyderabad — earn securely with escrow protection.
            </p>
            <div className="pt-2">
              <Link
                href="/owner"
                className="inline-flex items-center justify-center gap-2 px-8 py-3.5 rounded-full bg-white text-[#4f46e5] font-semibold text-base hover:bg-[#f0f0ff] transition-colors shadow-lg hover:shadow-xl active:scale-[0.98]"
              >
                Start earning
                <ArrowRight className="w-4 h-4" />
              </Link>
            </div>
          </div>

          {/* Right: Interactive Income Calculator */}
          <div className="w-full lg:w-[420px] bg-white/10 backdrop-blur-md border border-white/20 rounded-3xl p-6 sm:p-8 flex flex-col gap-6 shrink-0 z-10 text-white">
            <div className="flex items-center gap-2.5 pb-3 border-b border-white/10">
              <TrendingUp className="w-5 h-5 text-amber-300" />
              <h3 className="font-bold text-lg leading-none">Earnings Estimator</h3>
            </div>

            {/* Category tabs */}
            <div className="grid grid-cols-4 gap-1.5 p-1 bg-white/5 rounded-xl border border-white/5">
              {(Object.keys(CATEGORY_DEFAULTS) as CatKey[]).map((cat) => {
                const item = CATEGORY_DEFAULTS[cat]
                const Icon = item.icon
                const isActive = activeCat === cat
                return (
                  <button
                    key={cat}
                    onClick={() => handleCatChange(cat)}
                    className={`flex flex-col items-center gap-1 py-2 rounded-lg text-xs font-bold uppercase transition-all ${
                      isActive 
                        ? 'bg-white text-[#4f46e5] shadow-sm' 
                        : 'text-white/70 hover:text-white hover:bg-white/5'
                    }`}
                  >
                    <Icon className="w-4 h-4 shrink-0" />
                    <span>{item.name}</span>
                  </button>
                )
              })}
            </div>

            {/* Dynamic Slider controls */}
            <div className="space-y-4">
              <div className="space-y-1.5">
                <div className="flex justify-between text-xs font-semibold text-white/80">
                  <span>Daily Rental Rate</span>
                  <span className="text-white font-bold whitespace-nowrap">₹{'\u00A0'}{rate.toLocaleString('en-IN')}</span>
                </div>
                <input
                  type="range"
                  min={config.min}
                  max={config.max}
                  step={50}
                  value={rate}
                  onChange={(e) => setRate(Number(e.target.value))}
                  className="w-full h-1 bg-white/20 rounded-lg appearance-none cursor-pointer accent-white"
                />
              </div>

              <div className="space-y-1.5">
                <div className="flex justify-between text-xs font-semibold text-white/80">
                  <span>Occupancy per month</span>
                  <span className="text-white font-bold">{days} {days === 1 ? 'day' : 'days'}</span>
                </div>
                <input
                  type="range"
                  min={1}
                  max={15}
                  step={1}
                  value={days}
                  onChange={(e) => setDays(Number(e.target.value))}
                  className="w-full h-1 bg-white/20 rounded-lg appearance-none cursor-pointer accent-white"
                />
              </div>
            </div>

            {/* Income Display */}
            <div className="p-4 bg-white/5 border border-white/10 rounded-2xl flex flex-col items-center text-center">
              <span className="text-xs font-bold uppercase tracking-wider text-white/70">Estimated Monthly Earnings</span>
              <span className="text-3xl font-black text-amber-300 mt-1 whitespace-nowrap">₹{'\u00A0'}{calculatedIncome.toLocaleString('en-IN')}</span>
              <span className="text-xs text-emerald-300 font-semibold mt-1">0% owner commission · Keep 100% of your earnings</span>
            </div>

            {/* Disclaimer */}
            <p className="text-xs text-white/60 leading-relaxed text-center font-medium">
              *Estimates are illustrative, capped at 50% occupancy (15 days/mo). Actual earnings depend on rental rates, local demand, and seasons in Hyderabad. Owners keep 100% of rental earnings with 0% platform commissions.
            </p>
          </div>
        </div>
      </div>
    </section>
  )
}
