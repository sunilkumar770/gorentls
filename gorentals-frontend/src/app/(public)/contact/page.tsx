import Link from 'next/link';
import { Phone, Mail, MapPin, MessageSquare } from 'lucide-react';
import ContactForm from './ContactForm';

export const metadata = {
  title: 'Contact Us',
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
            <h3 className="text-base font-display font-bold text-[var(--text)] mb-1">WhatsApp Support</h3>
            <p className="text-[var(--text-faint)] text-xs mb-3">Mon-Sat, 9am–6pm IST</p>
            <a 
              href="https://wa.me/919491484248?text=Hello%20GoRentls%20Support" 
              target="_blank" 
              rel="noopener noreferrer" 
              className="text-sm font-semibold text-[var(--primary)] hover:underline"
            >
              Chat on WhatsApp
            </a>
          </div>

          {/* Card 3 */}
          <div className="bg-[var(--bg-card)] rounded-[var(--r-xl)] border border-[var(--border)] shadow-card p-6 text-center flex flex-col items-center">
            <div className="w-10 h-10 rounded-[var(--r-md)] bg-[var(--primary-light)] flex items-center justify-center text-[var(--primary)] mb-4">
              <MapPin className="w-5 h-5" />
            </div>
            <h3 className="text-base font-display font-bold text-[var(--text)] mb-1">Registered Office</h3>
            <p className="text-[var(--text-faint)] text-xs mb-3">GoRentls Technologies Private Limited</p>
            <span className="text-xs font-semibold text-[var(--text)] text-center leading-normal">
              3rd Floor, Workafella, Hitec City,<br />
              Madhapur, Hyderabad,<br />
              Telangana, 500081, India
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
            <ContactForm />
          </div>

          {/* Map/Address detail */}
          <div className="bg-[var(--bg-card)] rounded-[var(--r-xl)] border border-[var(--border)] shadow-card p-8 flex flex-col justify-between">
            <div className="space-y-4">
              <h3 className="text-lg font-display font-bold text-[var(--text)] mb-2">Office Location</h3>
              <p className="text-[var(--text-muted)] text-sm leading-relaxed">
                Our main office is located in the Hitec City tech cluster in Hyderabad. We handle fleet onboarding, customer support, and booking assistance from this central workspace.
              </p>
              <div className="border border-[var(--border)] rounded-[var(--r-md)] p-4 bg-[var(--bg)] space-y-2">
                <p className="text-xs font-bold text-[var(--primary)] uppercase tracking-wider">Registered Mailing Address</p>
                <p className="text-sm text-[var(--text)] font-semibold leading-normal">
                  GoRentls Technologies Private Limited<br />
                  3rd Floor, Workafella, Hitec City,<br />
                  Madhapur, Hyderabad,<br />
                  Telangana, 500081, India
                </p>
              </div>
            </div>

            <div className="mt-6 p-4 rounded-[var(--r-md)] bg-[var(--primary-light)] border border-[var(--primary)]/10 text-xs text-[var(--text-muted)] leading-relaxed">
              <strong>Looking to verify items or register as a store owner?</strong> Please make sure to complete the online <Link href="/dashboard/kyc" className="text-[var(--primary)] hover:underline font-semibold">Owner Verification</Link> checklist first.
            </div>
          </div>
        </div>
      </div>
    </div>
  );
}
