import Link from 'next/link';

export const metadata = {
  title: 'Terms of Service',
  description: 'Read the GoRentls Terms of Service governing your use of our peer-to-peer rental marketplace.',
  alternates: { canonical: 'https://www.gorentls.com/terms' },
};

const SECTIONS = [
  {
    title: '1. Acceptance of Terms',
    body: 'By accessing or using GoRentls, you agree to be bound by these Terms of Service. If you do not agree to these terms, please do not use our platform.',
  },
  {
    title: '2. Description of Service',
    body: 'GoRentls (operated by GoRentls Technologies Private Limited) is a specialized travel-vehicle charter marketplace connecting verified commercial fleet operators, travel agencies, and vehicle providers with tourists and corporate groups. We provide discovery, booking token advances, and verification infrastructure.',
  },
  {
    title: '3. User Accounts',
    body: 'You must be at least 18 years old to create an account. You are responsible for maintaining the security of your account credentials and for all activity that occurs under your account.',
  },
  {
    title: '4. Fleet Operator & Agency Obligations',
    body: 'Operators must maintain valid commercial vehicle registrations (RC), appropriate tourist permits (All India Tourist Permit, State Permit, or Rent-a-Cab license), active commercial insurance, and valid fitness certificates. Assigned drivers must possess valid commercial driving licenses and badges in compliance with the Motor Vehicles Act.',
  },
  {
    title: '5. Tourist & Customer Obligations',
    body: 'Customers must adhere to approved seating capacities and legal transport regulations. For self-drive vehicles (cars and bikes only), renters must hold a valid Indian or International driving license. Overloading vehicles, driving under the influence, or operating commercial buses/tempo travellers without an authorized commercial driver is strictly prohibited.',
  },
  {
    title: '6. Payments & Direct Counter Settlement',
    body: 'Bookings require an online booking token advance (15%) paid via Razorpay to confirm vehicle reservation. The remaining charter balance is payable directly to the fleet operator upon vehicle dispatch or counter handover. State border road taxes, toll charges, and parking fees are settled according to agreed charter terms.',
  },
  {
    title: '7. Prohibited Uses',
    body: 'Vehicles may not be used for illegal activities, contraband transportation, sub-leasing, unauthorized interstate border crossing without required permits, or hazardous driving. Violations result in immediate booking cancellation, forfeiture of deposits, and reporting to relevant transport authorities.',
  },
  {
    title: '8. Limitation of Liability',
    body: 'GoRentls facilitates marketplace discovery and advance token booking. Operators are directly responsible for vehicle roadworthiness and driver conduct. Our platform liability is limited to the platform fees paid in the 12 months preceding any claim.',
  },
  {
    title: '9. Governing Law',
    body: 'These terms are governed by the laws of India. Any disputes will be resolved in the competent courts of Hyderabad, Telangana.',
  },
  {
    title: '10. Contact',
    body: 'For questions regarding commercial charter terms or legal inquiries, contact legal@gorentls.com.',
  },
];

export default function TermsPage() {
  return (
    <div className="min-h-screen bg-[var(--bg)] pt-10 pb-24">
      <div className="max-w-3xl mx-auto px-4 sm:px-6 lg:px-8 w-full">

        {/* Header */}
        <div className="mb-12 pb-8 border-b border-[var(--border)]">
          <p className="text-xs font-bold uppercase tracking-[0.3em] text-[var(--primary)] mb-3">Legal</p>
          <h1 className="text-4xl md:text-5xl font-display font-bold tracking-tight text-[var(--text)] leading-tight mb-3">
            Terms of <span className="text-[var(--primary)]">Service</span>
          </h1>
          <p className="text-[var(--text-muted)] text-sm font-medium">Last updated: April 5, 2026</p>
        </div>

        {/* Content card */}
        <div className="bg-[var(--bg-card)] rounded-[var(--r-xl)] border border-[var(--border)] shadow-card p-8 md:p-10 space-y-8">
          {SECTIONS.map(section => (
            <div key={section.title} className="pb-8 border-b border-[var(--border)] last:border-0 last:pb-0">
              <h2 className="text-base font-display font-bold text-[var(--text)] mb-2">{section.title}</h2>
              <p className="text-[var(--text-muted)] leading-relaxed text-sm">{section.body}</p>
            </div>
          ))}
        </div>

        <div className="mt-8 flex flex-col sm:flex-row gap-4 items-center justify-between text-sm">
          <Link href="/privacy" className="text-[var(--primary)] font-semibold hover:underline">
            Read our Privacy Policy →
          </Link>
          <Link href="/help" className="text-[var(--text-muted)] hover:text-[var(--text)] transition-colors">
            Need help? Visit Help Center
          </Link>
        </div>
      </div>
    </div>
  );
}
