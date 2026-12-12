import Link from 'next/link';

export const metadata = {
  title: 'Damage & Security Policy',
  description: 'Understand GoRentls rules regarding vehicle damage, reporting procedures, security deposits, and liability.',
  alternates: { canonical: 'https://www.gorentls.com/damage-policy' },
};

const SECTIONS = [
  {
    title: '1. Renter Care and Responsibility',
    body: 'Renters and passengers must treat rented vehicles and chartered coaches with care. By accepting hand-over, the renter acknowledges the vehicle was received in working condition. Renters are responsible for returning the vehicle in the same condition, excluding normal wear and tear.',
  },
  {
    title: '2. Handover Condition Documentation',
    body: 'To protect both parties, owners and renters must document the condition of the vehicle at both handover and return. We highly recommend taking high-resolution, timestamped photographs and videos of all sides and functional parts of the vehicle prior to use.',
  },
  {
    title: '3. Damage Reporting Timeline',
    body: 'If a vehicle is damaged during the rental period, the owner must report the damage within 24 hours of the rental return. Damage reports must be accompanied by clear photo/video evidence from both handover and return to be eligible for claim processing.',
  },
  {
    title: '4. Security Deposit Deductions',
    body: 'If a valid damage report is submitted, GoRentls support will hold the renter\'s security deposit. Estimated repair costs or replacement costs will be deducted from the security deposit upon verification. The remaining balance will be returned to the renter.',
  },
  {
    title: '5. Intermediary Disclaimer',
    body: 'GoRentls is a technology platform. GoRentls is not the owner of listed vehicles. Verification does not constitute: inspection, warranty, certification, endorsement, guarantee of vehicle condition. Renter accepts all risks associated with the condition and operation of the rented vehicles.',
  },
  {
    title: '6. Disputes & Resolution',
    body: 'If a renter disputes a damage report, they have 24 hours to submit counter-evidence. GoRentls support acts as a mediator, reviewing evidence manually to resolve the dispute. Admin decisions are final.',
  },
];

export default function DamagePolicyPage() {
  return (
    <div className="min-h-screen bg-[var(--bg)] pt-10 pb-24">
      <div className="max-w-3xl mx-auto px-4 sm:px-6 lg:px-8 w-full">

        {/* Header */}
        <div className="mb-12 pb-8 border-b border-[var(--border)]">
          <p className="text-xs font-bold uppercase tracking-[0.3em] text-[var(--primary)] mb-3">Policy</p>
          <h1 className="text-4xl md:text-5xl font-display font-bold tracking-tight text-[var(--text)] leading-tight mb-3">
            Damage &amp; <span className="text-[var(--primary)]">Security</span>
          </h1>
          <p className="text-[var(--text-muted)] text-sm font-medium">Last updated: June 20, 2026</p>
        </div>

        {/* Disclaimer Highlight */}
        <div className="bg-rose-50 dark:bg-rose-950/20 border border-rose-200 dark:border-rose-900/30 rounded-2xl p-6 mb-8 text-rose-700 dark:text-rose-400 text-xs font-medium leading-relaxed">
          <p className="font-bold uppercase tracking-wider mb-2">⚠️ Intermediary Disclaimer</p>
          GoRentls is a technology platform. GoRentls is not the owner of listed vehicles. Verification does not constitute: inspection, warranty, certification, endorsement, guarantee of vehicle condition. Renters are advised to perform physical verification of vehicles at handover.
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
          <Link href="/dispute-policy" className="text-[var(--primary)] font-semibold hover:underline">
            Read our Dispute Policy →
          </Link>
          <Link href="/help" className="text-[var(--text-muted)] hover:text-[var(--text)] transition-colors">
            Need help? Visit Help Center
          </Link>
        </div>
      </div>
    </div>
  );
}
