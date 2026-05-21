"use client";
import { ArrowLeft } from 'lucide-react';
import { useRouter } from 'next/navigation';

export function MobileTopBar({ showBack = false }: { showBack?: boolean }) {
  const router = useRouter();
  return (
    <div className="md:hidden sticky top-0 z-[50] flex items-center justify-between h-14 px-4 bg-surface-base border-b border-border-subtle">
      {showBack ? (
        <button onClick={() => router.back()} className="p-2">
          <ArrowLeft size={20} />
        </button>
      ) : (
        <div className="w-9" />
      )}
      <span className="font-bold text-lg">GoRentals</span>
      <div className="w-9" />
    </div>
  );
}
