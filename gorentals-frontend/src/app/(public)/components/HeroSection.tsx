import Link from 'next/link';
import Image from 'next/image';
import { MapPin, ArrowRight } from 'lucide-react';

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
              <span>Peer-to-Peer Rental Network · Hyderabad, India</span>
            </div>

            <h1 className="text-4xl sm:text-5xl lg:text-6xl font-black text-text-primary mb-6 leading-[1.1] tracking-tight">
              Rent smarter. <br />
              <span className="text-brand-primary">Own less.</span>
            </h1>

            <p className="text-body-lg text-text-secondary max-w-lg mb-10 leading-relaxed">
              Rent professional cameras, premium bikes, cars, and event equipment from verified locals in Hyderabad. Fully protected payments with KYC verification.
            </p>

            <div className="flex flex-col sm:flex-row gap-4 w-full sm:w-auto">
              <Link
                href="/search"
                className="inline-flex items-center justify-center gap-2 px-8 py-3.5 rounded-full bg-brand-primary text-white font-semibold text-base hover:bg-brand-hover transition-colors shadow-md hover:shadow-lg active:scale-[0.98]"
              >
                Browse Rentals <ArrowRight className="w-4 h-4" aria-hidden="true" />
              </Link>
            </div>
          </div>

          {/* Right Column: Visual Category Collage */}
          <div className="lg:col-span-5 w-full animate-[fadeInUp_0.7s_ease-out_both]">
            <div className="relative grid grid-cols-2 gap-4 max-w-[480px] mx-auto lg:max-w-none">
              
              {/* Card 1: Camera */}
              <Link href="/search?category=cameras" className="relative aspect-[4/5] rounded-2xl overflow-hidden shadow-md border border-white/20 group hover:scale-[1.02] hover:rotate-[-1deg] transition-all duration-300 cursor-pointer block">
                <Image
                  src="/assets/images/hero/camera.jpg"
                  alt="Cameras for rent in Hyderabad"
                  fill
                  sizes="(max-width: 768px) 50vw, 250px"
                  priority={true}
                  className="object-cover group-hover:scale-105 transition-transform duration-500"
                />
                <div className="absolute inset-0 bg-gradient-to-t from-black/80 via-transparent to-transparent flex flex-col justify-end p-4">
                  <span className="text-xs font-black text-amber-300 uppercase tracking-widest">Capture</span>
                  <h3 className="text-sm font-bold text-white leading-tight">DSLR Cameras</h3>
                </div>
              </Link>

              {/* Card 2: Bike */}
              <Link href="/search?category=bikes" className="relative aspect-[4/5] rounded-2xl overflow-hidden shadow-md border border-white/20 group hover:scale-[1.02] hover:rotate-[1deg] transition-all duration-300 mt-4 lg:mt-8 cursor-pointer block">
                <Image
                  src="/assets/images/hero/bike.jpg"
                  alt="Bikes for rent in Hyderabad"
                  fill
                  sizes="(max-width: 768px) 50vw, 250px"
                  priority={true}
                  className="object-cover group-hover:scale-105 transition-transform duration-500"
                />
                <div className="absolute inset-0 bg-gradient-to-t from-black/80 via-transparent to-transparent flex flex-col justify-end p-4">
                  <span className="text-xs font-black text-amber-300 uppercase tracking-widest">Ride</span>
                  <h3 className="text-sm font-bold text-white leading-tight">Premium Bikes</h3>
                </div>
              </Link>

              {/* Card 3: Car */}
              <Link href="/search?category=cars" className="relative aspect-[4/5] rounded-2xl overflow-hidden shadow-md border border-white/20 group hover:scale-[1.02] hover:rotate-[1deg] transition-all duration-300 -mt-4 lg:-mt-8 cursor-pointer block">
                <Image
                  src="/assets/images/hero/car.jpg"
                  alt="Cars for rent in Hyderabad"
                  fill
                  sizes="(max-width: 768px) 50vw, 250px"
                  className="object-cover group-hover:scale-105 transition-transform duration-500"
                />
                <div className="absolute inset-0 bg-gradient-to-t from-black/80 via-transparent to-transparent flex flex-col justify-end p-4">
                  <span className="text-xs font-black text-amber-300 uppercase tracking-widest">Drive</span>
                  <h3 className="text-sm font-bold text-white leading-tight">Verified Cars</h3>
                </div>
              </Link>

              {/* Card 4: Event Equipment */}
              <Link href="/search?category=events" className="relative aspect-[4/5] rounded-2xl overflow-hidden shadow-md border border-white/20 group hover:scale-[1.02] hover:rotate-[-1deg] transition-all duration-300 cursor-pointer block">
                <Image
                  src="/assets/images/hero/events.jpg"
                  alt="Event gear for rent in Hyderabad"
                  fill
                  sizes="(max-width: 768px) 50vw, 250px"
                  className="object-cover group-hover:scale-105 transition-transform duration-500"
                />
                <div className="absolute inset-0 bg-gradient-to-t from-black/80 via-transparent to-transparent flex flex-col justify-end p-4">
                  <span className="text-xs font-black text-amber-300 uppercase tracking-widest">Host</span>
                  <h3 className="text-sm font-bold text-white leading-tight">Event Equipment</h3>
                </div>
              </Link>

            </div>
          </div>

        </div>
      </div>
    </section>
  );
}
