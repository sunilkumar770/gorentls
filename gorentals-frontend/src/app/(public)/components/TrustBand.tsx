import { ShieldCheck, ReceiptText, Lock, Star, Headphones } from 'lucide-react'

const TRUST_FEATURES = [
  {
    icon: ShieldCheck,
    title: 'Verified Operators',
    desc: 'Every travel agency and fleet operator completes strict KYC verification before listings are published.',
  },
  {
    icon: ReceiptText,
    title: 'Transparent Pricing',
    desc: 'No hidden fees. Advance booking token and counter balance are displayed clearly upfront.',
  },
  {
    icon: Lock,
    title: 'Booking Protection',
    desc: 'Advance booking tokens are processed securely via Razorpay, with balance settled directly at vehicle handover.',
  },
  {
    icon: Star,
    title: 'Review System',
    desc: 'Real reviews from completed charters build a trusted travel-vehicle marketplace.',
  },
  {
    icon: Headphones,
    title: 'Support Team',
    desc: 'Our dedicated team is ready to assist you with any questions or trip dispute claims.',
  },
]

export function TrustBand() {
  return (
    <section className="bg-[#213145] py-16 px-4 sm:px-6 lg:px-8">
      <div className="max-w-7xl mx-auto">
        {/* Section header */}
        <div className="text-center mb-12">
          <h2 className="text-headline-lg font-semibold text-white mb-3">
            Built for peace of mind
          </h2>
          <p className="text-white/60 font-medium max-w-xl mx-auto text-body-md">
            Verified travel agencies, commercial fleet operators & token-secured bookings.
          </p>
        </div>

        {/* Trust cards grid */}
        <div className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-3 xl:grid-cols-5 gap-5">
          {TRUST_FEATURES.map((f) => {
            const Icon = f.icon
            return (
              <div
                key={f.title}
                className="bg-white/5 backdrop-blur-sm border border-white/30 rounded-2xl p-6 space-y-3 hover:bg-white/10 transition-colors"
              >
                <div className="w-11 h-11 rounded-xl bg-white/10 border border-white/15 flex items-center justify-center text-[#F59E0B]">
                  <Icon className="w-5 h-5" />
                </div>
                <h3 className="font-semibold text-white text-base">{f.title}</h3>
                <p className="text-sm text-white/60 leading-relaxed">{f.desc}</p>
              </div>
            )
          })}
        </div>
      </div>
    </section>
  )
}
