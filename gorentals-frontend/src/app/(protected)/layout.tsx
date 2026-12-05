import type { Metadata } from 'next';
import { ErrorBoundary } from '@/components/ui/ErrorBoundary';
import { MobileTopBar } from "@/components/layout/MobileTopBar";
import { BottomNav } from "@/components/layout/BottomNav";
import { Navbar } from '@/components/layout/Navbar';
import { getLightweightUser } from '@/lib/auth';
import { redirect } from 'next/navigation';
import { NotificationsProvider } from '@/components/providers/NotificationsProvider';

export const metadata: Metadata = {
  robots: { index: false, follow: false },
};

/**
 * Layout for all protected routes (dashboard, bookings, profile, etc.).
 * Enforces server-side authentication and wraps the tree in an ErrorBoundary.
 */
export default async function ProtectedLayout({
  children,
}: {
  children: React.ReactNode;
}) {
  // Server-side auth check - redirect if not authenticated
  const user = await getLightweightUser();
  
  if (!user) {
    // Redirect to login, preserving the attempted URL
    redirect('/login?clear=true&from=/protected');
  }

  return (
    <NotificationsProvider userId={user.id}>
      <div className="flex min-h-screen flex-col bg-background">
        <div className="hidden md:block">
          <Navbar />
        </div>
        <MobileTopBar showBack isAuthenticated={!!user} />
        <main className="flex-1 pb-20 md:pb-0">
          <ErrorBoundary>
            {children}
          </ErrorBoundary>
        </main>
        <ErrorBoundary fallback={null}>
          <BottomNav userRole={user.role} />
        </ErrorBoundary>
      </div>
    </NotificationsProvider>
  );
}
