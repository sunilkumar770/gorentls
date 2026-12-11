import Link from 'next/link';
import Image from 'next/image';
import { MapPin, ArrowRight } from 'lucide-react';
import { HeroSearchBar } from './HeroSearchBar';

export function HeroSection() {
  return (
    <section className="relative min-h-[80vh] lg:min-h-[75vh] flex items-center bg-gradient-to-br from-brand-500/10 via-surface-base to-surface-raised/30 overflow-hidden py-12 lg:py-0">
      {/* Blur circle decorations */}
      <div className="absolute top-[-80px] right-[-80px] w-[320px] h-[320px] bg-brand-500/15 rounded-full blur-3xl pointer-events-none" aria-hidden="true" />
      <div className="absolute bottom-[-60px] left-[-60px] w-[240px] h-[240px] bg-brand-400/10 rounded-full blur-3xl pointer-events-none" aria-hidden="true" />
      <div className="absolute top-1/2 left-1/2 -translate-x-1/2 -translate-y-1/2 w-[500px] h-[500px] bg-brand-500/5 rounded-full blur-3xl pointer-events-none" aria-hidden="true" />

      <div className="relative z-10 w-full max-w-7xl mx-auto px-4 sm:px-6 lg:px-8">
        <div className="grid grid-cols-1 lg:grid-cols-12 gap-12 items-center">
          
          {/* Left Column: Headline and Call to Action */}
          <div className="lg:col-span-7 flex flex-col items-start text-left animate-[fadeInUp_0.5s_ease-out_both]">
            <div className="inline-flex items-center gap-2 px-4 py-2 mb-8 rounded-full border border-brand-400/30 bg-surface-lowest/80 backdrop-blur-sm text-brand-primary text-xs font-semibold shadow-sm">
              <MapPin className="w-3.5 h-3.5 shrink-0" aria-hidden="true" />
              <span>Travel Fleet & Tourist Vehicle Marketplace · Hyderabad & Pan-India</span>
            </div>

            <h1 className="text-4xl sm:text-5xl lg:text-6xl font-black text-text-primary mb-6 leading-[1.1] tracking-tight">
              Tour together. <br />
              <span className="text-brand-primary">Drive anywhere.</span>
            </h1>

            <p className="text-body-lg text-text-secondary max-w-lg mb-7 leading-relaxed">
              Rent verified cars, bikes, tempo travellers, and tourist coaches directly from trusted travel agencies and commercial fleet operators. Advance token booking with counter pickup.
            </p>

            <div className="w-full space-y-4">
              <HeroSearchBar />
              <div className="flex flex-wrap items-center gap-x-6 gap-y-2 text-sm font-semibold">
                <Link
                  href="/search"
                  className="inline-flex items-center gap-1.5 text-brand-primary hover:text-brand-hover transition-colors"
                >
                  Browse all vehicles <ArrowRight className="w-4 h-4" aria-hidden="true" />
                </Link>
                <Link
                  href="/owner"
                  className="inline-flex items-center text-text-secondary hover:text-text-primary transition-colors"
                >
                  List your fleet
                </Link>
              </div>
            </div>
          </div>

          {/* Right Column: Visual Category Collage */}
          <div className="lg:col-span-5 w-full animate-[fadeInUp_0.7s_ease-out_both]">
            <div className="relative grid grid-cols-2 gap-4 max-w-[480px] mx-auto lg:max-w-none">
              
              {/* Card 1: Tempo Traveller */}
              <Link href="/search?category=tempo_travellers" className="relative aspect-[4/5] rounded-2xl overflow-hidden shadow-md border border-white/20 group hover:scale-[1.02] hover:rotate-[-1deg] transition-all duration-300 cursor-pointer block">
                <Image
                  src="/assets/images/hero/tempo.jpg"
                  alt="Tempo Travellers for group tours in Hyderabad"
                  fill
                  sizes="(max-width: 768px) 50vw, 250px"
                  priority={true}
                  className="object-cover group-hover:scale-105 transition-transform duration-500"
                />
                <div className="absolute inset-0 bg-gradient-to-t from-black/80 via-transparent to-transparent flex flex-col justify-end p-4">
                  <span className="text-xs font-black text-amber-300 uppercase tracking-widest">Group Tour</span>
                  <h3 className="text-sm font-bold text-white leading-tight">Tempo Travellers</h3>
                </div>
              </Link>

              {/* Card 2: Bike */}
              <Link href="/search?category=bikes" className="relative aspect-[4/5] rounded-2xl overflow-hidden shadow-md border border-white/20 group hover:scale-[1.02] hover:rotate-[1deg] transition-all duration-300 mt-4 lg:mt-8 cursor-pointer block">
                <Image
                  src="/assets/images/hero/bike.jpg"
                  alt="Bikes and scooters for rent in Hyderabad"
                  fill
                  sizes="(max-width: 768px) 50vw, 250px"
                  priority={true}
                  className="object-cover group-hover:scale-105 transition-transform duration-500"
                />
                <div className="absolute inset-0 bg-gradient-to-t from-black/80 via-transparent to-transparent flex flex-col justify-end p-4">
                  <span className="text-xs font-black text-amber-300 uppercase tracking-widest">Ride</span>
                  <h3 className="text-sm font-bold text-white leading-tight">Bikes & Scooters</h3>
                </div>
              </Link>

              {/* Card 3: Car & SUV */}
              <Link href="/search?category=cars" className="relative aspect-[4/5] rounded-2xl overflow-hidden shadow-md border border-white/20 group hover:scale-[1.02] hover:rotate-[1deg] transition-all duration-300 -mt-4 lg:-mt-8 cursor-pointer block">
                <Image
                  src="/assets/images/hero/car.jpg"
                  alt="Cars and SUVs for rent in Hyderabad"
                  fill
                  sizes="(max-width: 768px) 50vw, 250px"
                  priority={true}
                  className="object-cover group-hover:scale-105 transition-transform duration-500"
                />
                <div className="absolute inset-0 bg-gradient-to-t from-black/80 via-transparent to-transparent flex flex-col justify-end p-4">
                  <span className="text-xs font-black text-amber-300 uppercase tracking-widest">Drive</span>
                  <h3 className="text-sm font-bold text-white leading-tight">Cars & SUVs</h3>
                </div>
              </Link>

              {/* Card 4: Tourist Coach */}
              <Link href="/search?category=buses" className="relative aspect-[4/5] rounded-2xl overflow-hidden shadow-md border border-white/20 group hover:scale-[1.02] hover:rotate-[-1deg] transition-all duration-300 cursor-pointer block">
                <Image
                  src="/assets/images/hero/bus.jpg"
                  alt="Tourist buses and coaches for charter in Hyderabad"
                  fill
                  sizes="(max-width: 768px) 50vw, 250px"
                  priority={true}
                  className="object-cover group-hover:scale-105 transition-transform duration-500"
                />
                <div className="absolute inset-0 bg-gradient-to-t from-black/80 via-transparent to-transparent flex flex-col justify-end p-4">
                  <span className="text-xs font-black text-amber-300 uppercase tracking-widest">Charter</span>
                  <h3 className="text-sm font-bold text-white leading-tight">Tourist Coaches</h3>
                </div>
              </Link>

            </div>
          </div>

        </div>
      </div>
    </section>
  );
}
