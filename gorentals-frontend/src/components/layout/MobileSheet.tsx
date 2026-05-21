"use client";

import * as React from "react";
import { Sheet, SheetContent, SheetHeader, SheetTitle, SheetTrigger } from "@/components/ui/sheet";
import { cn } from "@/lib/utils";

interface MobileSheetProps {
  trigger: React.ReactNode;
  title: string;
  children: React.ReactNode;
  className?: string;
}

export function MobileSheet({ trigger, title, children, className }: MobileSheetProps) {
  return (
    <Sheet>
      <SheetTrigger asChild>{trigger}</SheetTrigger>
      <SheetContent
        side="bottom"
        className={cn(
          "h-[85dvh] rounded-t-2xl border-t px-0 pb-0 pt-4",
          className
        )}
      >
        <SheetHeader className="px-4 pb-2">
          <SheetTitle className="text-left text-base">{title}</SheetTitle>
        </SheetHeader>
        <div className="overflow-y-auto px-4 pb-8 h-full">{children}</div>
      </SheetContent>
    </Sheet>
  );
}
