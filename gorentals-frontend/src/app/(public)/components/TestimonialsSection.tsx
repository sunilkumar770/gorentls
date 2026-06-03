import React from 'react';
import { Star, CheckCircle, Quote } from 'lucide-react';
import { getHomepageTestimonials } from '@/services/reviews';

export async function TestimonialsSection() {
  const testimonials = await getHomepageTestimonials();

  // Fail-closed: Render absolutely nothing if there are no reviews in the database
  if (!testimonials || testimonials.length === 0) {
    return null;
  }

  return (
    <section className="bg-surface-subtle/40 border-y border-border-subtle/30 py-20">
      <div className="max-w-7xl mx-auto px-4 sm:px-6 lg:px-8">
        
        {/* Section Header */}
        <div className="text-center max-w-xl mx-auto mb-16 space-y-4">
          <h2 className="text-3xl font-black text-[#0B1C30] tracking-tight sm:text-4xl">
            Real Renters. Real Trust.
          </h2>
          <p className="text-sm font-semibold text-text-secondary">
            Verified rental handovers completed across Hyderabad. Zero fabricated profiles.
          </p>
        </div>

        {/* Testimonials Grid */}
        <div className="grid grid-cols-1 md:grid-cols-2 lg:grid-cols-3 gap-8">
          {testimonials.map((t) => (
            <div 
              key={t.id} 
              className="bg-surface-lowest dark:bg-surface-lowest border border-border-subtle/50 rounded-3xl p-8 flex flex-col justify-between shadow-[0px_4px_20px_rgba(11,28,48,0.02)] hover:shadow-lg hover:border-indigo-500/20 transition-all duration-300 relative group"
            >
              <Quote className="absolute top-6 right-8 w-10 h-10 text-indigo-500/5 group-hover:text-indigo-500/10 transition-colors pointer-events-none" />
              
              <div className="space-y-4">
                {/* Stars Row */}
                <div className="flex items-center gap-1">
                  {[...Array(5)].map((_, i) => (
                    <Star 
                      key={i} 
                      className={`w-4 h-4 ${
                        i < t.rating 
                          ? 'text-[var(--trust-gold)] fill-[var(--trust-gold)]' 
                          : 'text-text-muted fill-text-muted'
                      }`} 
                    />
                  ))}
                </div>

                {/* Comment Text */}
                <p className="text-sm text-text-secondary leading-relaxed font-medium italic">
                  "{t.comment}"
                </p>
              </div>

              {/* Renter Profile details */}
              <div className="mt-8 pt-6 border-t border-border-subtle/40 flex items-center justify-between gap-4">
                <div>
                  <h4 className="font-bold text-sm text-[#0B1C30] leading-none">
                    {t.reviewer?.full_name}
                  </h4>
                  {t.listing && (
                    <p className="text-[10px] text-text-tertiary font-bold mt-1">
                      Rented: {t.listing.title}
                    </p>
                  )}
                </div>
                <div className="flex items-center gap-1 px-2.5 py-1 rounded-full bg-emerald-50 dark:bg-emerald-950/20 text-emerald-600 dark:text-emerald-400 text-[10px] font-bold uppercase tracking-wider shrink-0">
                  <CheckCircle className="w-3 h-3 fill-emerald-600 dark:fill-emerald-400 text-white dark:text-slate-900" />
                  <span>Verified</span>
                </div>
              </div>
            </div>
          ))}
        </div>

      </div>
    </section>
  );
}
