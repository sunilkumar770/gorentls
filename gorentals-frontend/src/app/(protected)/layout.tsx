import { ErrorBoundary } from '@/components/ui/ErrorBoundary';
import { MobileTopBar } from "@/components/layout/MobileTopBar";

/**
 * Layout for all protected routes (dashboard, bookings, profile, etc.).
 * Wraps the entire protected tree in an ErrorBoundary.
 */
export default function ProtectedLayout({
  children,
}: {
  children: React.ReactNode;
}) {
  return (
    <div className="flex min-h-screen flex-col bg-background">
      <MobileTopBar showBack />
      <main className="flex-1">
        <ErrorBoundary>
          {children}
        </ErrorBoundary>
      </main>
    </div>
  );
}
