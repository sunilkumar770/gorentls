import Link from 'next/link';
import { LogoMark } from '@/components/ui/Logo';
import FooterGuard from './FooterGuard';

const FOOTER_LINKS = {
  Discover: [
    { href: '/search', label: 'Browse all items' },
    { href: '/stores', label: 'Owner stores' },
  ],
  Rent: [
    { href: '/rent/cars', label: 'Cars' },
    { href: '/rent/bikes', label: 'Bikes' },
    { href: '/rent/electronics', label: 'Electronics' },
    { href: '/rent/furniture', label: 'Furniture' },
  ],
  Support: [
    { href: '/about', label: 'About Us' },
    { href: '/contact', label: 'Contact' },
    { href: '/refund', label: 'Refund Policy' },
  ],
  Legal: [
    { href: '/terms', label: 'Terms of Service' },
    { href: '/privacy', label: 'Privacy Policy' },
  ],
};

function FooterContent() {
  return (
    <footer className="bg-surface-subtle border-t border-border-subtle">
      <div className="max-w-7xl mx-auto px-4 sm:px-6 lg:px-8 py-16">
        <div className="grid grid-cols-1 sm:grid-cols-2 md:grid-cols-4 gap-12">
          {/* Brand column */}
          <div className="space-y-5 md:col-span-1">
            <Link href="/" aria-label="GoRentals home">
              <LogoMark />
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

        {/* Bottom bar */}
        <div className="pt-8 mt-12 border-t border-border-subtle flex flex-col sm:flex-row items-center justify-between gap-4">
          <p className="text-xs text-text-muted">
            &copy; {new Date().getFullYear()} GoRentals. All rights reserved.
          </p>
          <p className="text-xs text-text-muted">Made with ❤️ in India</p>
        </div>
      </div>
    </footer>
  );
}

// Server Component - renders footer HTML on server to eliminate CLS
// Exported as both named and default for compatibility
export function Footer() {
  return (
    <FooterGuard>
      <FooterContent />
    </FooterGuard>
  );
}

export default Footer;
