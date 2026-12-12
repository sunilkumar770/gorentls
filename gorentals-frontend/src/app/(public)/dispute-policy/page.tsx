import Link from 'next/link';

export const metadata = {
  title: 'Dispute Resolution Policy',
  description: 'Learn about the dispute resolution process, mediation timelines, and evidence rules on GoRentls.',
  alternates: { canonical: 'https://www.gorentls.com/dispute-policy' },
};

const SECTIONS = [
  {
    title: '1. Dispute Initiation',
    body: 'If a dispute arises (regarding vehicle condition, security deposits, cancellations, or damages), either owner or renter can file a dispute within 24 hours of the rental return or cancellation date. Disputes must be filed through the GoRentls platform.',
  },
  {
    title: '2. Dispute States',
    body: 'Disputes move through the following states: (1) Open: dispute is filed and awaits renter/owner evidence; (2) Under Review: GoRentls support is manually reviewing the evidence; (3) Resolved: GoRentls has issued a final resolution (payout, partial payout, or refund); (4) Rejected: dispute claim was rejected due to lack of evidence or policy violations.',
  },
  {
    title: '3. Evidence Submission Guidelines',
    body: 'Parties must submit clear evidence to support their claim. This includes: (1) Timestamped high-resolution photos or videos of the vehicle; (2) In-app message logs showing agreement; (3) Delivery receipts or tracking logs. Counter-evidence must be submitted within 24 hours of dispute notification.',
  },
  {
    title: '4. Intermediary Status and Liabilities',
    body: 'GoRentls serves solely as a marketplace technology platform intermediary. GoRentls does not inspect, certify, guarantee, or warranty the condition, safety, or legality of any listed vehicles. We mediate disputes in good faith based on user-submitted evidence, but do not assume liability for transactions.',
  },
  {
    title: '5. Resolution and Payout Rules',
    body: 'Upon manual review, the GoRentls admin will issue a resolution. Funds held in booking protection will be distributed as payouts to the owner or refunded to the renter according to the dispute resolution terms. All manual admin resolutions are final and binding.',
  },
];

export default function DisputePolicyPage() {
  return (
    <div className="min-h-screen bg-[var(--bg)] pt-10 pb-24">
      <div className="max-w-3xl mx-auto px-4 sm:px-6 lg:px-8 w-full">

        {/* Header */}
        <div className="mb-12 pb-8 border-b border-[var(--border)]">
          <p className="text-xs font-bold uppercase tracking-[0.3em] text-[var(--primary)] mb-3">Policy</p>
          <h1 className="text-4xl md:text-5xl font-display font-bold tracking-tight text-[var(--text)] leading-tight mb-3">
            Dispute <span className="text-[var(--primary)]">Resolution</span>
          </h1>
          <p className="text-[var(--text-muted)] text-sm font-medium">Last updated: June 20, 2026</p>
        </div>

        {/* Disclaimer Highlight */}
        <div className="bg-rose-50 dark:bg-rose-950/20 border border-rose-200 dark:border-rose-900/30 rounded-2xl p-6 mb-8 text-rose-700 dark:text-rose-400 text-xs font-medium leading-relaxed">
          <p className="font-bold uppercase tracking-wider mb-2">⚠️ Intermediary Disclaimer</p>
          GoRentls is a technology platform. GoRentls is not the owner of listed vehicles. Verification does not constitute: inspection, warranty, certification, endorsement, guarantee of vehicle condition. Dispute resolution is mediated based strictly on evidence provided by the parties.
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
          <Link href="/damage-policy" className="text-[var(--primary)] font-semibold hover:underline">
            Read our Damage Policy →
          </Link>
          <Link href="/help" className="text-[var(--text-muted)] hover:text-[var(--text)] transition-colors">
            Need help? Visit Help Center
          </Link>
        </div>
      </div>
    </div>
  );
}
