import Link from 'next/link';
import { LogoMark } from '@/components/ui/Logo';

const FOOTER_LINKS = {
  Discover: [
    { href: '/search',        label: 'Browse All Items' },
    { href: '/how-it-works',  label: 'How It Works' },
    { href: '/owner',         label: 'List Gear & Earn' },
    { href: '/stores',        label: 'Owner Stores'      },
    { href: '/rent/cars',     label: 'Car Rentals' },
    { href: '/rent/bikes',    label: 'Bike Rentals' },
    { href: '/rent/cameras',  label: 'Camera Rentals' },
    { href: '/rent/electronics', label: 'Electronics Rentals' },
    { href: '/rent/event-equipment', label: 'Event Equipment' },
  ],
  Company: [
    { href: '/about',    label: 'About Us'    },
    { href: '/contact',  label: 'Contact Us'  },
    { href: '/pricing',  label: 'Pricing Plans' },
    { href: '/trust',    label: 'Trust Center'},
    { href: '/owner-verification',  label: 'Owner Verification'},
  ],
  Policies: [
    { href: '/terms',               label: 'Terms of Service' },
    { href: '/privacy',             label: 'Privacy Policy'   },
    { href: '/cancellation-policy',  label: 'Cancellation Policy' },
    { href: '/refund',              label: 'Refund Policy' },
    { href: '/rental-agreement',    label: 'Rental Agreement' },
    { href: '/damage-policy',       label: 'Damage Policy'    },
    { href: '/dispute-policy',      label: 'Dispute Policy'   },
  ],
  Support: [
    { href: '/help',    label: 'Help Center' },
  ],
};

const TOP_CITIES_RENTALS = [
  { href: '/rent/cars/hyderabad', label: 'Cars in Hyderabad' },
  { href: '/rent/bikes/hyderabad', label: 'Bikes in Hyderabad' },
  { href: '/rent/cameras/hyderabad', label: 'Cameras in Hyderabad' },
  { href: '/rent/cars/bengaluru', label: 'Cars in Bengaluru' },
  { href: '/rent/bikes/bengaluru', label: 'Bikes in Bengaluru' },
  { href: '/rent/cameras/bengaluru', label: 'Cameras in Bengaluru' },
  { href: '/rent/cars/mumbai', label: 'Cars in Mumbai' },
  { href: '/rent/bikes/mumbai', label: 'Bikes in Mumbai' },
  { href: '/rent/cameras/mumbai', label: 'Cameras in Mumbai' },
];

export function Footer() {
  return (
    <footer className="bg-surface-subtle border-t border-border-subtle">
      <div className="max-w-7xl mx-auto px-4 sm:px-6 lg:px-8 py-16">
        <div className="grid grid-cols-1 sm:grid-cols-2 md:grid-cols-4 gap-12">
          {/* Brand column */}
          <div className="space-y-5 md:col-span-1">
            <Link href="/" aria-label="GoRentls home" className="flex items-center gap-2 group">
              <LogoMark />
              <span className="font-display text-xl font-bold text-text-primary tracking-tight">
                GoRentls
              </span>
            </Link>
            <p className="text-sm text-text-secondary leading-relaxed">
              The peer-to-peer rental marketplace. Own less, experience more.
            </p>
          </div>

          {/* Link columns */}
          {Object.entries(FOOTER_LINKS).map(([category, links]) => (
            <div key={category}>
              <h4 className="text-xs font-bold text-text-muted uppercase tracking-widest mb-5">
                {category}
              </h4>
              <ul className="space-y-3">
                {links.map((link) => (
                  <li key={link.href}>
                    <Link
                      href={link.href}
                      className="text-sm text-text-secondary hover:text-brand-600 transition-colors font-medium"
                    >
                      {link.label}
                    </Link>
                  </li>
                ))}
              </ul>
            </div>
          ))}
        </div>

        {/* Top Cities Links Matrix (Crawl Path Integration) */}
        <div className="pt-8 mt-12 border-t border-border-subtle">
          <h4 className="text-xs font-bold text-text-muted uppercase tracking-widest mb-4">
            Popular Local Rentals
          </h4>
          <div className="flex flex-wrap gap-x-6 gap-y-2.5">
            {TOP_CITIES_RENTALS.map((item) => (
              <Link
                key={item.href}
                href={item.href}
                className="text-xs text-text-secondary hover:text-brand-600 transition-colors font-medium"
              >
                {item.label}
              </Link>
            ))}
          </div>
        </div>

        {/* Intermediary Legal Disclaimer */}
        <div className="pt-8 mt-8 border-t border-border-subtle">
          <p className="text-xs text-text-muted leading-relaxed max-w-5xl font-medium">
            <strong>Intermediary Disclaimer:</strong> GoRentls is a technology platform. GoRentls is not the owner of listed items. Verification does not constitute: inspection, warranty, certification, endorsement, guarantee of item condition. Renters are advised to perform physical verification of items at handover.
          </p>
        </div>

        {/* Bottom bar */}
        <div className="pt-8 mt-8 border-t border-border-subtle flex flex-col sm:flex-row items-center justify-between gap-4">
          <p className="text-xs text-text-muted font-medium">
            © {new Date().getFullYear()} GoRentls Technologies Private Limited · Hyderabad, India
          </p>
          <div className="flex items-center gap-4 text-xs text-text-muted font-medium">
            <Link href="/privacy" className="hover:text-text-secondary transition-colors">Privacy</Link>
            <span aria-hidden="true">·</span>
            <Link href="/terms"   className="hover:text-text-secondary transition-colors">Terms</Link>
            <span aria-hidden="true">·</span>
            <Link href="/sitemap" className="hover:text-text-secondary transition-colors">Sitemap</Link>
          </div>
        </div>
      </div>
    </footer>
  );
}

export default Footer;
