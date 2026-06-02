import type { Metadata } from 'next';

export const metadata: Metadata = {
  title: 'About GoRentals — India\'s Trusted P2P Rental Marketplace',
  description:
    'Learn about GoRentals — the peer-to-peer rental marketplace connecting owners and renters across India. Verified listings, escrow protection, and zero heavy deposits.',
  alternates: { canonical: 'https://www.gorentls.com/about' },
  openGraph: {
    title: 'About GoRentals',
    description: 'India\'s trusted P2P rental platform for cameras, bikes, cars, tools and more.',
    url: 'https://www.gorentls.com/about',
  },
};

export default function AboutPage() {
  return (
    <main className="min-h-screen bg-white dark:bg-gray-950">
      {/* Hero */}
      <section className="bg-gradient-to-br from-indigo-600 to-blue-700 text-white py-20 px-6 text-center">
        <p className="text-sm font-semibold uppercase tracking-widest mb-3 text-indigo-200">
          Our Story
        </p>
        <h1 className="text-4xl md:text-5xl font-extrabold mb-4">
          About <span className="text-yellow-300">GoRentals</span>
        </h1>
        <p className="max-w-2xl mx-auto text-lg text-indigo-100">
          We are building India&apos;s most trusted peer-to-peer rental marketplace — making premium
          equipment accessible to everyone, everywhere.
        </p>
      </section>

      {/* Mission */}
      <section className="max-w-4xl mx-auto px-6 py-16">
        <h2 className="text-2xl font-bold text-gray-900 dark:text-white mb-4">Our Mission</h2>
        <p className="text-gray-600 dark:text-gray-300 text-lg leading-relaxed mb-6">
          GoRentals was founded on a simple belief: most high-value equipment sits idle 90% of the
          time. A DSLR camera gathering dust, a power drill used twice a year, a car parked all
          week. We built GoRentals to change that — connecting owners who want to earn with renters
          who need gear without buying it.
        </p>
        <p className="text-gray-600 dark:text-gray-300 text-lg leading-relaxed">
          Every rental on our platform is protected by escrow payments, KYC-verified owners, and
          damage protection policies — so both sides can transact with complete confidence.
        </p>
      </section>

      {/* Values */}
      <section className="bg-gray-50 dark:bg-gray-900 py-16 px-6">
        <div className="max-w-4xl mx-auto">
          <h2 className="text-2xl font-bold text-gray-900 dark:text-white mb-10 text-center">
            What We Stand For
          </h2>
          <div className="grid grid-cols-1 md:grid-cols-3 gap-8">
            {[
              {
                title: 'Trust First',
                desc: 'Every owner is KYC-verified. Every payment is held in escrow until the rental is complete.',
              },
              {
                title: 'Made for India',
                desc: 'Built for Indian renters — UPI payments, local pickup, and support in your language.',
              },
              {
                title: 'Zero Heavy Deposits',
                desc: 'Our escrow model means you never lock up large deposits. Pay only for what you rent.',
              },
            ].map((v) => (
              <div
                key={v.title}
                className="bg-white dark:bg-gray-800 rounded-2xl p-6 shadow-sm border border-gray-100 dark:border-gray-700"
              >
                <h3 className="text-lg font-semibold text-gray-900 dark:text-white mb-2">
                  {v.title}
                </h3>
                <p className="text-gray-500 dark:text-gray-400 text-sm">{v.desc}</p>
              </div>
            ))}
          </div>
        </div>
      </section>

      {/* Stats */}
      <section className="max-w-4xl mx-auto px-6 py-16">
        <h2 className="text-2xl font-bold text-gray-900 dark:text-white mb-10 text-center">
          GoRentals at a Glance
        </h2>
        <div className="grid grid-cols-2 md:grid-cols-4 gap-6 text-center">
          {[
            { label: 'Categories', value: '20+' },
            { label: 'Cities', value: '10+' },
            { label: 'Verified Owners', value: 'Growing' },
            { label: 'Founded', value: '2026' },
          ].map((s) => (
            <div key={s.label} className="p-4">
              <p className="text-3xl font-extrabold text-indigo-600 dark:text-indigo-400">
                {s.value}
              </p>
              <p className="text-sm text-gray-500 dark:text-gray-400 mt-1">{s.label}</p>
            </div>
          ))}
        </div>
      </section>

      {/* CTA */}
      <section className="bg-indigo-600 text-white py-14 px-6 text-center">
        <h2 className="text-2xl font-bold mb-4">Ready to start renting?</h2>
        <p className="text-indigo-200 mb-8">
          Browse thousands of verified listings across India.
        </p>
        <a
          href="/search"
          className="inline-block bg-white text-indigo-600 font-semibold px-8 py-3 rounded-full hover:bg-indigo-50 transition"
        >
          Browse Listings
        </a>
      </section>
    </main>
  );
}
