import { Phone, Mail, MapPin, MessageSquare } from 'lucide-react';
import { Button } from '@/components/ui/Button';
import { Input } from '@/components/ui/Input';

export const metadata = {
  title: 'Contact Us — GoRentls',
  description: 'Reach out to the GoRentls support team for any queries, disputes, or feedback regarding listings and rentals in Hyderabad.',
  alternates: { canonical: 'https://www.gorentls.com/contact' },
};

export default function ContactPage() {
  return (
    <div className="min-h-screen bg-[var(--bg)] pt-10 pb-24">
      <div className="max-w-4xl mx-auto px-4 sm:px-6 lg:px-8 w-full">
        {/* Header */}
        <div className="mb-12 pb-8 border-b border-[var(--border)] text-center">
          <p className="text-xs font-bold uppercase tracking-[0.3em] text-[var(--primary)] mb-3">Support</p>
          <h1 className="text-4xl md:text-5xl font-display font-bold tracking-tight text-[var(--text)] leading-tight mb-4">
            Contact <span className="text-[var(--primary)]">Us</span>
          </h1>
          <p className="text-[var(--text-muted)] text-base font-medium max-w-lg mx-auto">
            Got questions? We are here to help you. Reach out through any of our channels.
          </p>
        </div>

        {/* Contact info grid */}
        <div className="grid grid-cols-1 md:grid-cols-3 gap-6 mb-12">
          {/* Card 1 */}
          <div className="bg-[var(--bg-card)] rounded-[var(--r-xl)] border border-[var(--border)] shadow-card p-6 text-center flex flex-col items-center">
            <div className="w-10 h-10 rounded-[var(--r-md)] bg-[var(--primary-light)] flex items-center justify-center text-[var(--primary)] mb-4">
              <Mail className="w-5 h-5" />
            </div>
            <h3 className="text-base font-display font-bold text-[var(--text)] mb-1">Email Us</h3>
            <p className="text-[var(--text-faint)] text-xs mb-3">Response within 4 hours</p>
            <a href="mailto:support@gorentls.com" className="text-sm font-semibold text-[var(--primary)] hover:underline">
              support@gorentls.com
            </a>
          </div>

          {/* Card 2 */}
          <div className="bg-[var(--bg-card)] rounded-[var(--r-xl)] border border-[var(--border)] shadow-card p-6 text-center flex flex-col items-center">
            <div className="w-10 h-10 rounded-[var(--r-md)] bg-[var(--primary-light)] flex items-center justify-center text-[var(--primary)] mb-4">
              <Phone className="w-5 h-5" />
            </div>
            <h3 className="text-base font-display font-bold text-[var(--text)] mb-1">Call / WhatsApp</h3>
            <p className="text-[var(--text-faint)] text-xs mb-3">Mon-Sat, 9am–6pm IST</p>
            <a href="tel:+914040000000" className="text-sm font-semibold text-[var(--primary)] hover:underline">
              +91 40 4000 0000
            </a>
          </div>

          {/* Card 3 */}
          <div className="bg-[var(--bg-card)] rounded-[var(--r-xl)] border border-[var(--border)] shadow-card p-6 text-center flex flex-col items-center">
            <div className="w-10 h-10 rounded-[var(--r-md)] bg-[var(--primary-light)] flex items-center justify-center text-[var(--primary)] mb-4">
              <MapPin className="w-5 h-5" />
            </div>
            <h3 className="text-base font-display font-bold text-[var(--text)] mb-1">Office Address</h3>
            <p className="text-[var(--text-faint)] text-xs mb-3">Hyderabad Headquarters</p>
            <span className="text-sm font-semibold text-[var(--text)]">
              Madhapur, Hyderabad, TS
            </span>
          </div>
        </div>

        {/* Message form and map mock */}
        <div className="grid grid-cols-1 md:grid-cols-2 gap-8">
          {/* Form */}
          <div className="bg-[var(--bg-card)] rounded-[var(--r-xl)] border border-[var(--border)] shadow-card p-8">
            <h3 className="text-lg font-display font-bold text-[var(--text)] mb-6 flex items-center gap-2">
              <MessageSquare className="w-5 h-5 text-[var(--primary)]" />
              Send a Message
            </h3>
            <form className="space-y-4" action="#" method="POST">
              <div className="space-y-1">
                <label className="text-xs font-semibold text-[var(--text-muted)]">Full Name</label>
                <Input type="text" placeholder="Your Name" required className="text-sm" />
              </div>
              <div className="space-y-1">
                <label className="text-xs font-semibold text-[var(--text-muted)]">Email Address</label>
                <Input type="email" placeholder="email@example.com" required className="text-sm" />
              </div>
              <div className="space-y-1">
                <label className="text-xs font-semibold text-[var(--text-muted)]">Message</label>
                <textarea 
                  placeholder="Tell us what you need help with..." 
                  required 
                  rows={4}
                  className="w-full bg-[var(--bg)] border border-[var(--border)] px-4 py-3 rounded-[var(--r-md)] text-[var(--text)] placeholder-[var(--text-faint)] focus:outline-none focus:ring-2 focus:ring-[var(--primary)] transition-all text-sm resize-none"
                />
              </div>
              <Button type="submit" className="w-full">
                Submit Message
              </Button>
            </form>
          </div>

          {/* Map/Address detail */}
          <div className="bg-[var(--bg-card)] rounded-[var(--r-xl)] border border-[var(--border)] shadow-card p-8 flex flex-col justify-between">
            <div className="space-y-4">
              <h3 className="text-lg font-display font-bold text-[var(--text)] mb-2">Office Location</h3>
              <p className="text-[var(--text-muted)] text-sm leading-relaxed">
                Our main office is located in the Hitec City tech cluster in Hyderabad. We handle developer operations, customer success, and disputes from this central workspace.
              </p>
              <div className="border border-[var(--border)] rounded-[var(--r-md)] p-4 bg-[var(--bg)] space-y-2">
                <p className="text-xs font-bold text-[var(--primary)] uppercase tracking-wider">Mailing Address</p>
                <p className="text-sm text-[var(--text)] font-semibold leading-normal">
                  GoRentls HQ<br />
                  3rd Floor, Workafella, Hitec City,<br />
                  Madhapur, Hyderabad,<br />
                  Telangana, 500081, India
                </p>
              </div>
            </div>

            <div className="mt-6 p-4 rounded-[var(--r-md)] bg-[var(--primary-light)] border border-[var(--primary)]/10 text-xs text-[var(--text-muted)] leading-relaxed">
              <strong>Looking to verify items or register as a store owner?</strong> Please make sure to complete the online <a href="/owner-verification" className="text-[var(--primary)] hover:underline font-semibold">Owner Verification</a> checklist first.
            </div>
          </div>
        </div>
      </div>
    </div>
  );
}
