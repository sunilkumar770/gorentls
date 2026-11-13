export const preferredRegion = 'bom1';
export const maxDuration = 15;

import type { Metadata } from 'next';
import { getLightweightUser } from '@/lib/auth';
import { resolveAccountType } from '@/lib/roleResolver';
import { Navbar } from '@/components/layout/Navbar';
import { Footer } from '@/components/layout/Footer';
import { DashboardNav } from '@/app/(dashboard)/components/DashboardNav';
import { MobileTopBar } from '@/components/layout/MobileTopBar';
import { BottomNav } from '@/components/layout/BottomNav';
import { ErrorBoundary } from '@/components/ui/ErrorBoundary';

export const metadata: Metadata = {
  title: 'Partner Your Travel Fleet | Travel Agencies & Fleet Operators | GoRentls',
  description:
    'List commercial cars, bikes, vans, tempo travellers, and buses on GoRentls. Connect directly with travel agencies, corporate planners, and tourists with 0% owner commission.',
  alternates: {
    canonical: 'https://www.gorentls.com/owner',
  },
  robots: {
    index: true,
    follow: true,
  },
  openGraph: {
    title: 'Partner Your Travel Fleet | Travel Agencies & Fleet Operators | GoRentls',
    description:
      'List commercial cars, bikes, vans, tempo travellers, and buses on GoRentls. Connect directly with travel agencies, corporate planners, and tourists with 0% owner commission.',
    url: 'https://www.gorentls.com/owner',
    siteName: 'GoRentls',
    locale: 'en_IN',
    type: 'website',
  },
};

export default async function OwnerLayout({
  children,
}: {
  children: React.ReactNode;
}) {
  const user = await getLightweightUser();
  const accountType = user ? resolveAccountType(user.userType, user.role) : null;
  const isOwnerOrAdmin = accountType === 'OWNER' || accountType === 'ADMIN' || accountType === 'SUPER_ADMIN';

  // If visitor is unauthenticated: render public navbar + footer shell
  if (!user) {
    return (
      <div className="flex min-h-screen flex-col bg-background">
        <Navbar />
        <main className="flex-1 pt-16 flex flex-col">{children}</main>
        <Footer />
      </div>
    );
  }

  // Authenticated verified owner or admin: render dashboard command center shell
  return (
    <div className="flex min-h-screen flex-col bg-background">
      <div className="hidden md:block">
        <DashboardNav user={user} />
      </div>
      <MobileTopBar isAuthenticated={true} />
      <main className="flex-1 pb-20 md:pb-0 max-w-7xl mx-auto w-full px-4 sm:px-6 lg:px-8 py-8 md:pt-8 pt-4">
        {children}
      </main>
      <ErrorBoundary fallback={null}>
        <BottomNav userRole={user.role} />
      </ErrorBoundary>
    </div>
  );
}
