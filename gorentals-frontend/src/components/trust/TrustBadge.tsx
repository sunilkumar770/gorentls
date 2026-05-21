"use client";

import { cn } from "@/lib/utils";
import {
  ShieldCheck,
  BadgeCheck,
  Clock,
  Lock,
  UserCheck,
  Star,
  Sparkles,
} from "lucide-react";

export type TrustBadgeVariant =
  | "verified"
  | "escrow"
  | "kyc"
  | "fast-return"
  | "insured"
  | "top-rated"
  | "new";

interface TrustBadgeProps {
  variant: TrustBadgeVariant;
  size?: "sm" | "md";
  className?: string;
}

const badgeConfig: Record<
  TrustBadgeVariant,
  {
    label: string;
    icon: React.ComponentType<{ className?: string }>;
    color: string;
    bgColor: string;
    borderColor: string;
  }
> = {
  verified: {
    label: "Verified Owner",
    icon: BadgeCheck,
    color: "text-emerald-700 dark:text-emerald-400",
    bgColor: "bg-emerald-50/60 dark:bg-emerald-950/20",
    borderColor: "border-emerald-100/80 dark:border-emerald-900/30",
  },
  escrow: {
    label: "Escrow Secured",
    icon: Lock,
    color: "text-indigo-700 dark:text-indigo-400",
    bgColor: "bg-indigo-50/60 dark:bg-indigo-950/20",
    borderColor: "border-indigo-100/80 dark:border-indigo-900/30",
  },
  kyc: {
    label: "KYC Approved",
    icon: UserCheck,
    color: "text-blue-700 dark:text-blue-400",
    bgColor: "bg-blue-50/60 dark:bg-blue-950/20",
    borderColor: "border-blue-100/80 dark:border-blue-900/30",
  },
  "fast-return": {
    label: "Instant Return",
    icon: Clock,
    color: "text-amber-700 dark:text-amber-400",
    bgColor: "bg-amber-50/60 dark:bg-amber-950/20",
    borderColor: "border-amber-100/80 dark:border-amber-900/30",
  },
  insured: {
    label: "Damage Cover",
    icon: ShieldCheck,
    color: "text-violet-700 dark:text-violet-400",
    bgColor: "bg-violet-50/60 dark:bg-violet-950/20",
    borderColor: "border-violet-100/80 dark:border-violet-900/30",
  },
  "top-rated": {
    label: "Top Rated",
    icon: Star,
    color: "text-rose-700 dark:text-rose-400",
    bgColor: "bg-rose-50/60 dark:bg-rose-950/20",
    borderColor: "border-rose-100/80 dark:border-rose-900/30",
  },
  new: {
    label: "New Gear",
    icon: Sparkles,
    color: "text-amber-700 dark:text-amber-400",
    bgColor: "bg-amber-50/60 dark:bg-amber-950/20",
    borderColor: "border-amber-100/80 dark:border-amber-900/30",
  },
};

export default function TrustBadge({ variant, size = "md", className }: TrustBadgeProps) {
  const config = badgeConfig[variant];
  if (!config) return null;

  const Icon = config.icon;

  const sizeStyles = {
    sm: "text-[10px] px-2 py-0.5 gap-1",
    md: "text-xs px-2.5 py-1 gap-1.5",
  };

  const iconStyles = {
    sm: "w-3 h-3",
    md: "w-3.5 h-3.5",
  };

  return (
    <span
      className={cn(
        "inline-flex items-center font-bold rounded-full border transition-all duration-200 hover:scale-[1.02] active:scale-[0.98] select-none",
        config.bgColor,
        config.borderColor,
        config.color,
        sizeStyles[size],
        className
      )}
    >
      <Icon className={cn("shrink-0", iconStyles[size])} />
      {config.label}
    </span>
  );
}
