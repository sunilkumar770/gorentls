"use client";

import TrustBadge, { TrustBadgeVariant } from "./TrustBadge";

interface TrustBarProps {
  className?: string;
  variants?: TrustBadgeVariant[];
}

export default function TrustBar({
  className = "",
  variants = ["verified", "escrow", "kyc", "insured"],
}: TrustBarProps) {
  return (
    <div className={`flex flex-wrap gap-2 items-center ${className}`}>
      {variants.map((v) => (
        <TrustBadge key={v} variant={v} />
      ))}
    </div>
  );
}
