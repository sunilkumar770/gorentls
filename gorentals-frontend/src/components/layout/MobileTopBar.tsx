"use client";

import { useRouter } from "next/navigation";
import { ArrowLeft } from "lucide-react";
import { Button } from "@/components/ui/Button";

interface MobileTopBarProps {
  title?: string;
  showBack?: boolean;
  rightAction?: React.ReactNode;
}

export function MobileTopBar({ title, showBack = true, rightAction }: MobileTopBarProps) {
  const router = useRouter();

  return (
    <header className="sticky top-0 z-40 flex h-14 items-center border-b bg-background/95 px-4 backdrop-blur md:hidden">
      <div className="flex w-12 shrink-0 items-center">
        {showBack && (
          <Button
            variant="ghost"
            onClick={() => router.back()}
            aria-label="Go back"
            className="h-10 w-10 p-0 hover:bg-transparent"
          >
            <ArrowLeft className="h-5 w-5" />
          </Button>
        )}
      </div>
      <div className="flex-1 text-center">
        {title && <h1 className="text-sm font-semibold">{title}</h1>}
      </div>
      <div className="flex w-12 shrink-0 items-center justify-end">
        {rightAction}
      </div>
    </header>
  );
}
