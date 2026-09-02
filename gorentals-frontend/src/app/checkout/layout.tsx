import type { Metadata } from 'next';
import { MobileTopBar } from "@/components/layout/MobileTopBar";

export const metadata: Metadata = {
  robots: { index: false, follow: false },
};

export default function CheckoutLayout({ children }: { children: React.ReactNode }) {
  return (
    <div className="flex min-h-screen flex-col bg-background">
      <MobileTopBar showBack title="Checkout" />
      <main className="flex-1">{children}</main>
    </div>
  );
}
