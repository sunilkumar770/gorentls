import Link from 'next/link';
import { Typography } from '@/components/ui/Typography';

const sitemapSections = [
  {
    title: 'Discover',
    links: [
      { label: 'Browse All Vehicles', href: '/search' },
      { label: 'How It Works', href: '/how-it-works' },
      { label: 'Partner Fleet & Earn', href: '/owner' },
      { label: 'Fleet Operator Stores', href: '/stores' },
      { label: 'Cars', href: '/search?category=cars' },
      { label: 'Bikes', href: '/search?category=bikes' },
      { label: 'Vans', href: '/search?category=vans' },
      { label: 'Tempo Travellers', href: '/search?category=tempo_travellers' },
      { label: 'Mini Buses', href: '/search?category=mini_buses' },
      { label: 'Buses', href: '/search?category=buses' },
    ],
  },
  {
    title: 'Company',
    links: [
      { label: 'About Us', href: '/about' },
      { label: 'Contact Us', href: '/contact' },
      { label: 'Pricing Plans', href: '/pricing' },
      { label: 'Trust Center', href: '/trust' },
      { label: 'Owner Verification', href: '/dashboard/kyc' },
    ],
  },
  {
    title: 'Policies',
    links: [
      { label: 'Terms of Service', href: '/terms' },
      { label: 'Privacy Policy', href: '/privacy' },
      { label: 'Cancellation Policy', href: '/cancellation-policy' },
      { label: 'Refund Policy', href: '/cancellation-policy' },
      { label: 'Rental Agreement', href: '/rental-agreement' },
      { label: 'Damage Policy', href: '/damage-policy' },
      { label: 'Dispute Policy', href: '/dispute-policy' },
    ],
  },
  {
    title: 'Support',
    links: [
      { label: 'Help Center', href: '/help' },
      { label: 'Contact Support', href: '/contact' },
    ],
  },
];

export default function SitemapPage() {
  return (
    <div className="max-w-4xl mx-auto px-4 py-16 animate-in fade-in duration-normal">
      <div className="mb-10 text-center md:text-left">
        <Typography variant="h1" className="mb-2">
          Sitemap
        </Typography>
        <Typography variant="body-md" className="text-text-secondary">
          Navigate and find pages across the GoRentls platform.
        </Typography>
      </div>

      <div className="grid grid-cols-2 md:grid-cols-4 gap-8">
        {sitemapSections.map((section) => (
          <div key={section.title} className="space-y-4">
            <Typography variant="body-xs" className="font-bold text-text-muted uppercase tracking-widest">
              {section.title}
            </Typography>
            <ul className="space-y-2.5">
              {section.links.map((link) => (
                <li key={`${link.href}-${link.label}`}>
                  <Link href={link.href} className="text-sm font-medium text-text-secondary hover:text-brand-primary transition-colors">
                    {link.label}
                  </Link>
                </li>
              ))}
            </ul>
          </div>
        ))}
      </div>
    </div>
  );
}
