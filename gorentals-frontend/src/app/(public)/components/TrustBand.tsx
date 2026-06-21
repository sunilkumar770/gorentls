const TRUST_FEATURES = [
  {
    icon: '🔐',
    title: 'Verified Owners',
    desc: 'Every owner completes strict identity verification before listings are published.',
  },
  {
    icon: '🏷️',
    title: 'Transparent Pricing',
    desc: 'No hidden fees. Platform fees and security deposits are displayed clearly upfront.',
  },
  {
    icon: '🔒',
    title: 'Booking Protection',
    desc: 'Your payments are held securely and protected throughout the rental lifecycle.',
  },
  {
    icon: '⭐',
    title: 'Review System',
    desc: 'Real reviews from completed bookings build a trusted peer-to-peer community.',
  },
  {
    icon: '🤝',
    title: 'Support Team',
    desc: 'Our dedicated team is ready to assist you with any questions or dispute claims.',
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
            GoRentls is the most secure peer-to-peer rental marketplace in India.
          </p>
        </div>

        {/* Trust cards grid */}
        <div className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-3 xl:grid-cols-5 gap-5">
          {TRUST_FEATURES.map((f) => (
            <div
              key={f.title}
              className="bg-white/5 backdrop-blur-sm border border-white/30 rounded-2xl p-6 space-y-3 hover:bg-white/10 transition-colors"
            >
              <div className="text-3xl">{f.icon}</div>
              <h3 className="font-semibold text-white text-base">{f.title}</h3>
              <p className="text-sm text-white/60 leading-relaxed">{f.desc}</p>
            </div>
          ))}
        </div>
      </div>
    </section>
  )
}
