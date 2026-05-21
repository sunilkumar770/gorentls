import { Shield, CheckCircle, ShieldCheck } from 'lucide-react';

export default function TrustBar({ variants = ["verified"], className = "" }: { variants?: string[], className?: string }) {
  return (
    <div className={`flex flex-wrap gap-3 ${className}`}>
      {variants.includes("verified") && (
        <div className="flex items-center gap-1.5 text-xs text-status-success-text font-medium bg-status-success-bg/10 px-2 py-1 rounded-full">
          <CheckCircle size={14} /> Verified Listing
        </div>
      )}
      {variants.includes("escrow") && (
        <div className="flex items-center gap-1.5 text-xs text-brand-700 font-medium bg-brand-50 px-2 py-1 rounded-full">
          <ShieldCheck size={14} /> Escrow Protected
        </div>
      )}
      {variants.includes("insured") && (
        <div className="flex items-center gap-1.5 text-xs text-amber-700 font-medium bg-amber-50 px-2 py-1 rounded-full">
          <Shield size={14} /> Fully Insured
        </div>
      )}
    </div>
  );
}
