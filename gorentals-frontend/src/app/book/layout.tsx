import { MobileTopBar } from "@/components/layout/MobileTopBar";

export default function BookLayout({ children }: { children: React.ReactNode }) {
  return (
    <div className="flex min-h-screen flex-col bg-background">
      <MobileTopBar showBack title="Booking" />
      <main className="flex-1">{children}</main>
    </div>
  );
}
