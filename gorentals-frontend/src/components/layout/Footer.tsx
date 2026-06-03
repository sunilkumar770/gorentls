import Link from 'next/link';
import { LogoMark } from '@/components/ui/Logo';

const FOOTER_LINKS = {
  Discover: [
    { href: '/search',  label: 'Browse All Items' },
    { href: '/stores',  label: 'Owner Stores'      },
  ],
  Company: [
    { href: '/about',    label: 'About Us'    },
    { href: '/contact',  label: 'Contact Us'  },
    { href: '/trust',    label: 'Trust Center'},
  ],
  Policies: [
    { href: '/terms',              label: 'Terms of Service' },
    { href: '/privacy',            label: 'Privacy Policy'   },
    { href: '/refund',             label: 'Refund Policy'    },
    { href: '/owner-verification',  label: 'Owner Verification'},
  ],
  Support: [
    { href: '/help',    label: 'Help Center' },
  ],
};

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

        {/* Bottom bar */}
        <div className="pt-8 mt-12 border-t border-border-subtle flex flex-col sm:flex-row items-center justify-between gap-4">
          <p className="text-xs text-text-muted font-medium">
            © {new Date().getFullYear()} GoRentls · Hyderabad, India
          </p>
          <div className="flex items-center gap-4 text-xs text-text-muted font-medium">
            <Link href="/privacy" className="hover:text-text-secondary transition-colors">Privacy</Link>
            <span aria-hidden="true">·</span>
            <Link href="/terms"   className="hover:text-text-secondary transition-colors">Terms</Link>
            <span aria-hidden="true">·</span>
            <Link href="/sitemap.xml" className="hover:text-text-secondary transition-colors">Sitemap</Link>
          </div>
        </div>
      </div>
    </footer>
  );
}

export default Footer;
