// Enforce serverless function execution to sit directly next to the Supabase Mumbai instance
export const preferredRegion = 'bom1'; // Vercel Mumbai (bom1) regional routing hook
export const maxDuration = 15;        // Prevent long server execution hangs

import type { Metadata } from 'next';
import { getLightweightUser } from '@/lib/auth';
import { redirect } from 'next/navigation';
import { MobileTopBar } from '@/components/layout/MobileTopBar';
import { BottomNav } from '@/components/layout/BottomNav';
import { DashboardNav } from './components/DashboardNav';
import { ErrorBoundary } from '@/components/ui/ErrorBoundary';
import { NotificationsProvider } from '@/components/providers/NotificationsProvider';

export const metadata: Metadata = {
  robots: { index: false, follow: false },
};

export default async function DashboardLayout({
  children,
}: {
  children: React.ReactNode
}) {
  const user = await getLightweightUser()

  if (!user) redirect('/login?clear=true&redirect=/dashboard')

  return (
    <NotificationsProvider userId={user.id}>
      <div className="flex min-h-screen flex-col bg-background">
        {/* Desktop navigation */}
        <div className="hidden md:block">
          <DashboardNav 
            user={user} 
          />
        </div>
        {/* Mobile top bar */}
        <MobileTopBar isAuthenticated={!!user} />
        
        <main className="flex-1 pb-20 md:pb-0 max-w-7xl mx-auto w-full px-4 sm:px-6 lg:px-8 py-8 md:pt-8 pt-4">
          {children}
        </main>
        
        {/* Mobile bottom nav isolated with ErrorBoundary to eliminate layout boundary inversion */}
        <ErrorBoundary fallback={null}>
          <BottomNav userRole={user.role} />
        </ErrorBoundary>
      </div>
    </NotificationsProvider>
  )
}

