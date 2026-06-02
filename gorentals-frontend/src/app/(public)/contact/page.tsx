import type { Metadata } from 'next';

export const metadata: Metadata = {
  title: 'Contact Us — GoRentals Support & Help',
  description:
    'Get in touch with the GoRentals team for support, partnership enquiries, or general questions about our peer-to-peer rental marketplace.',
  alternates: { canonical: 'https://www.gorentls.com/contact' },
  openGraph: {
    title: 'Contact GoRentals',
    description: 'Reach out to GoRentals for support or partnership enquiries.',
    url: 'https://www.gorentls.com/contact',
  },
};

export default function ContactPage() {
  return (
    <main className="min-h-screen bg-white dark:bg-gray-950">
      {/* Hero */}
      <section className="bg-gradient-to-br from-indigo-600 to-blue-700 text-white py-20 px-6 text-center">
        <p className="text-sm font-semibold uppercase tracking-widest mb-3 text-indigo-200">
          Support
        </p>
        <h1 className="text-4xl md:text-5xl font-extrabold mb-4">
          Contact <span className="text-yellow-300">Us</span>
        </h1>
        <p className="max-w-xl mx-auto text-lg text-indigo-100">
          We typically respond within 24 hours on business days.
        </p>
      </section>

      {/* Contact Options */}
      <section className="max-w-4xl mx-auto px-6 py-16 grid grid-cols-1 md:grid-cols-3 gap-8">
        {[
          {
            icon: '📧',
            title: 'Email Support',
            detail: 'support@gorentls.com',
            desc: 'For bookings, disputes, or account issues.',
            href: 'mailto:support@gorentls.com',
            label: 'Send Email',
          },
          {
            icon: '💬',
            title: 'Live Chat',
            detail: 'Available in-app',
            desc: 'Use the chat bubble inside the app for fastest help.',
            href: '/help',
            label: 'Go to Help',
          },
          {
            icon: '🤝',
            title: 'Partnerships',
            detail: 'partner@gorentls.com',
            desc: 'Fleet owners, brands, or B2B rental enquiries.',
            href: 'mailto:partner@gorentls.com',
            label: 'Contact Partners',
          },
        ].map((c) => (
          <div
            key={c.title}
            className="bg-white dark:bg-gray-800 rounded-2xl p-6 shadow-sm border border-gray-100 dark:border-gray-700 flex flex-col"
          >
            <span className="text-4xl mb-4">{c.icon}</span>
            <h2 className="text-lg font-semibold text-gray-900 dark:text-white mb-1">{c.title}</h2>
            <p className="text-indigo-600 dark:text-indigo-400 font-medium text-sm mb-2">{c.detail}</p>
            <p className="text-gray-500 dark:text-gray-400 text-sm flex-1">{c.desc}</p>
            <a
              href={c.href}
              className="mt-4 inline-block text-center bg-indigo-600 text-white text-sm font-semibold px-5 py-2 rounded-full hover:bg-indigo-700 transition"
            >
              {c.label}
            </a>
          </div>
        ))}
      </section>

      {/* FAQ Redirect */}
      <section className="bg-gray-50 dark:bg-gray-900 py-12 px-6 text-center">
        <h2 className="text-xl font-bold text-gray-900 dark:text-white mb-3">
          Looking for quick answers?
        </h2>
        <p className="text-gray-500 dark:text-gray-400 mb-6">
          Our Help Center covers most common questions about bookings, payments, and disputes.
        </p>
        <a
          href="/help"
          className="inline-block bg-indigo-600 text-white font-semibold px-8 py-3 rounded-full hover:bg-indigo-700 transition"
        >
          Visit Help Center
        </a>
      </section>

      {/* Address */}
      <section className="max-w-4xl mx-auto px-6 py-12 text-center">
        <p className="text-sm text-gray-400 dark:text-gray-500">
          GoRentals · Hyderabad, Telangana, India · support@gorentls.com
        </p>
      </section>
    </main>
  );
}
