import type { Metadata } from 'next';

export const metadata: Metadata = {
  title: 'Refund & Cancellation Policy — GoRentals',
  description:
    'Understand the GoRentals refund and cancellation policy. Learn how our escrow-based payment system protects both renters and owners on every transaction.',
  alternates: { canonical: 'https://www.gorentls.com/refund' },
  openGraph: {
    title: 'Refund & Cancellation Policy — GoRentals',
    description: 'GoRentals refund and cancellation policy for all rental transactions.',
    url: 'https://www.gorentls.com/refund',
  },
};

const sections = [
  {
    title: '1. Escrow Payment Model',
    body: 'All payments on GoRentals are held in escrow. Your payment is only released to the owner after the rental is successfully completed. If a rental is cancelled before pickup, the escrow is reversed to your original payment method.',
  },
  {
    title: '2. Renter Cancellations',
    body: 'If you cancel more than 48 hours before the rental start time, you receive a full refund minus payment gateway fees (typically 2-3%). If you cancel within 48 hours, a cancellation fee of up to 20% of the rental amount may apply. No-shows are not eligible for refunds.',
  },
  {
    title: '3. Owner Cancellations',
    body: 'If an owner cancels a confirmed booking, the renter receives a full refund including all fees. Owners who repeatedly cancel confirmed bookings may have their listings suspended.',
  },
  {
    title: '4. Dispute Resolution',
    body: 'If there is a dispute between a renter and an owner (e.g., item not as described, damage claims), GoRentals will hold the escrow payment and investigate within 5 business days. Our team will review evidence submitted by both parties and issue a fair resolution.',
  },
  {
    title: '5. Damage Claims',
    body: 'If an item is damaged during the rental period, the owner must report it within 24 hours of the item being returned. GoRentals will mediate using photos, communication logs, and KYC records. Damage deductions are taken from the renter\'s security deposit where applicable.',
  },
  {
    title: '6. Refund Processing Time',
    body: 'Approved refunds are processed within 5–7 business days. The actual credit to your bank account or UPI depends on your payment provider and may take an additional 2–3 business days.',
  },
  {
    title: '7. Contact for Refund Queries',
    body: 'For any refund or cancellation queries, contact us at support@gorentls.com with your Booking ID. We will respond within 24 business hours.',
  },
];

export default function RefundPage() {
  return (
    <main className="min-h-screen bg-white dark:bg-gray-950">
      {/* Hero */}
      <section className="bg-gradient-to-br from-indigo-600 to-blue-700 text-white py-20 px-6 text-center">
        <p className="text-sm font-semibold uppercase tracking-widest mb-3 text-indigo-200">
          Legal
        </p>
        <h1 className="text-4xl md:text-5xl font-extrabold mb-4">
          Refund &amp; <span className="text-yellow-300">Cancellation</span> Policy
        </h1>
        <p className="max-w-xl mx-auto text-lg text-indigo-100">
          Last updated: June 2, 2026
        </p>
      </section>

      {/* Policy Sections */}
      <section className="max-w-3xl mx-auto px-6 py-16 space-y-10">
        {sections.map((s) => (
          <div key={s.title}>
            <h2 className="text-xl font-bold text-gray-900 dark:text-white mb-3">{s.title}</h2>
            <p className="text-gray-600 dark:text-gray-300 leading-relaxed">{s.body}</p>
          </div>
        ))}
      </section>

      {/* Contact CTA */}
      <section className="bg-gray-50 dark:bg-gray-900 py-12 px-6 text-center">
        <h2 className="text-xl font-bold text-gray-900 dark:text-white mb-3">
          Need help with a refund?
        </h2>
        <p className="text-gray-500 dark:text-gray-400 mb-6">
          Our support team is here to help you resolve any payment or cancellation issue.
        </p>
        <a
          href="/contact"
          className="inline-block bg-indigo-600 text-white font-semibold px-8 py-3 rounded-full hover:bg-indigo-700 transition"
        >
          Contact Support
        </a>
      </section>
    </main>
  );
}
