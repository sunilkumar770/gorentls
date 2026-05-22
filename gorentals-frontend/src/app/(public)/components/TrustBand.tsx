const TRUST_FEATURES = [
  {
    icon: '🔐',
    title: 'KYC Verified',
    desc: 'Every owner completes identity verification before their listings go live on our platform.',
  },
  {
    icon: '🔒',
    title: 'Escrow Protection',
    desc: 'Your payments are held securely in escrow and only released when the rental is confirmed.',
  },
  {
    icon: '⭐',
    title: 'Verified Reviews',
    desc: 'Real feedback from real transactions ensures a high-quality community experience.',
  },
  {
    icon: '💬',
    title: 'Direct Messaging',
    desc: 'Coordinate pickup, delivery, and questions directly with the owner before you book.',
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
            GoRentals is the most secure peer-to-peer rental marketplace in India.
          </p>
        </div>

        {/* Trust cards grid */}
        <div className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-4 gap-5">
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
