import type { Metadata } from 'next'
import HelpPage from './HelpClient'

export const metadata: Metadata = {
  title: 'Help Center — FAQ, Support & Safety Guide',
  description:
    'Get answers to frequently asked questions about GoRentals. Learn how rentals work, payment processing, escrow protection, KYC verification, and how to contact support.',
  alternates: { canonical: 'https://www.gorentls.com/help' },
}

export default function Page() {
  return <HelpPage />
}
