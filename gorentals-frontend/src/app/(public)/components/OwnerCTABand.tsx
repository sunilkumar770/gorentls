'use client'

import React, { useState } from 'react'
import Link from 'next/link'
import { ArrowRight, TrendingUp, Bike, Car, Bus } from 'lucide-react'

const CATEGORY_DEFAULTS = {
  car:   { name: 'Car / SUV',         min: 1000, max: 15000, val: 2800,  icon: Car },
  bike:  { name: 'Bike / Scooter',    min: 300,  max: 4000,  val: 800,   icon: Bike },
  tempo: { name: 'Tempo Traveller',   min: 3500, max: 20000, val: 5500,  icon: Bus },
  bus:   { name: 'Tourist Coach',     min: 7000, max: 40000, val: 12000, icon: Bus },
}

type CatKey = 'car' | 'bike' | 'tempo' | 'bus';

export function OwnerCTABand() {
  const [activeCat, setActiveCat] = useState<CatKey>('car')
  const [rate, setRate] = useState<number>(CATEGORY_DEFAULTS.car.val)
  const [days, setDays] = useState<number>(15)

  const config = CATEGORY_DEFAULTS[activeCat]

  const handleCatChange = (cat: CatKey) => {
    setActiveCat(cat)
    setRate(CATEGORY_DEFAULTS[cat].val)
  }

  // Potential monthly income: daily rate * days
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
              Turn your commercial fleet into{' '}
              <span className="text-[#a5b4fc]">high-yield bookings</span>
            </h2>
            <p className="text-white/80 text-body-md leading-relaxed">
              List your cars, bikes, tempo travellers, and tourist coaches on GoRentls.
              Connect with verified tourists and corporate charters — receive instant booking token advances and direct counter settlement.
            </p>
            <div className="pt-2">
              <Link
                href="/owner"
                className="inline-flex items-center justify-center gap-2 px-8 py-3.5 rounded-full bg-white text-[#4f46e5] font-semibold text-base hover:bg-[#f0f0ff] transition-colors shadow-lg hover:shadow-xl active:scale-[0.98]"
              >
                List Your Fleet
                <ArrowRight className="w-4 h-4" />
              </Link>
            </div>
          </div>

          {/* Right: Interactive Income Calculator */}
          <div className="w-full lg:max-w-md bg-white/10 backdrop-blur-md rounded-2xl p-6 border border-white/20 text-white space-y-6 shadow-inner">
            <div className="flex items-center justify-between">
              <span className="text-xs uppercase font-bold tracking-wider text-white/70">
                Estimated Fleet Earnings
              </span>
              <div className="flex items-center gap-1 text-xs text-white/90 bg-white/10 px-2.5 py-1 rounded-full border border-white/20">
                <TrendingUp className="w-3.5 h-3.5 text-amber-300" />
                <span>Commercial Rates</span>
              </div>
            </div>

            {/* Category selector pills */}
            <div className="grid grid-cols-4 gap-1.5 p-1 bg-black/20 rounded-xl">
              {(Object.keys(CATEGORY_DEFAULTS) as CatKey[]).map((cat) => {
                const item = CATEGORY_DEFAULTS[cat]
                const Icon = item.icon
                const isActive = activeCat === cat
                return (
                  <button
                    key={cat}
                    onClick={() => handleCatChange(cat)}
                    className={`flex flex-col items-center justify-center py-2 px-1 rounded-lg text-xs font-semibold transition-all ${
                      isActive
                        ? 'bg-white text-[#4f46e5] shadow'
                        : 'text-white/80 hover:text-white hover:bg-white/10'
                    }`}
                  >
                    <Icon className="w-4 h-4 mb-1 shrink-0" />
                    <span className="truncate max-w-full text-[11px]">{item.name.split(' ')[0]}</span>
                  </button>
                )
              })}
            </div>

            {/* Sliders */}
            <div className="space-y-4 pt-2">
              <div>
                <div className="flex justify-between text-xs text-white/80 mb-1">
                  <span>Daily Rental Rate</span>
                  <span className="font-bold text-white">₹{rate.toLocaleString('en-IN')}/day</span>
                </div>
                <input
                  type="range"
                  min={config.min}
                  max={config.max}
                  step={100}
                  value={rate}
                  onChange={(e) => setRate(Number(e.target.value))}
                  className="w-full accent-white bg-white/20 rounded-lg h-1.5 cursor-pointer"
                />
              </div>

              <div>
                <div className="flex justify-between text-xs text-white/80 mb-1">
                  <span>Days Booked Per Month</span>
                  <span className="font-bold text-white">{days} days</span>
                </div>
                <input
                  type="range"
                  min={1}
                  max={30}
                  value={days}
                  onChange={(e) => setDays(Number(e.target.value))}
                  className="w-full accent-white bg-white/20 rounded-lg h-1.5 cursor-pointer"
                />
              </div>
            </div>

            {/* Result display */}
            <div className="pt-4 border-t border-white/20 flex items-baseline justify-between">
              <div>
                <p className="text-xs text-white/70">Potential monthly payout</p>
                <p className="text-3xl font-extrabold text-amber-300">
                  ₹{calculatedIncome.toLocaleString('en-IN')}
                </p>
              </div>
              <p className="text-[11px] text-white/60 text-right">
                Direct Settlement<br />
                Token Protected
              </p>
            </div>
          </div>
        </div>
      </div>
    </section>
  )
}
