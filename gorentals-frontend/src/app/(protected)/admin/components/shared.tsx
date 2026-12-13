// src/app/(protected)/admin/components/shared.tsx
'use client';

import React, { ReactNode } from 'react';
import { Search, X, ChevronLeft, ChevronRight } from 'lucide-react';

export function StatusBadge({ status }: { status: string }) {
  const s = (status ?? '').toUpperCase();
  const map: Record<string, string> = {
    ACTIVE: 'bg-[#f97316]/10 text-[#9d4300]',
    CONFIRMED: 'bg-blue-100/50 text-blue-700',
    APPROVED: 'bg-emerald-100/70 text-emerald-700',
    PENDING: 'bg-amber-100/50 text-amber-700',
    COMPLETED: 'bg-[#251913]/5 text-[#8c7164]',
    REJECTED: 'bg-red-100/50 text-red-600',
    CANCELLED: 'bg-red-100/50 text-red-600',
    SUSPENDED: 'bg-red-100/50 text-red-600',
    PAID: 'bg-emerald-100/70 text-emerald-700',
    UNPAID: 'bg-amber-100/50 text-amber-700',
    RENTER: 'bg-sky-100/50 text-sky-700',
    OWNER: 'bg-purple-100/50 text-purple-700',
    ADMIN: 'bg-[#f97316] text-white',
  };
  return (
    <span className={`px-2.5 py-1 rounded-full text-[10px] font-bold uppercase tracking-wider ${map[s] ?? 'bg-[#251913]/5 text-[#8c7164]'}`}>
      {status ?? '—'}
    </span>
  );
}

export function Pagination({
  page, totalPages, onPrev, onNext,
}: {
  page: number; totalPages: number;
  onPrev: () => void; onNext: () => void;
}) {
  return (
    <div className="flex items-center gap-3 justify-end mt-4">
      <button onClick={onPrev} disabled={page === 0}
        className="p-1.5 rounded-lg border border-[#251913]/10 disabled:opacity-40 hover:bg-[#251913]/5 transition-colors">
        <ChevronLeft size={16} />
      </button>
      <span className="text-sm text-[#8c7164]">
        Page {page + 1} of {Math.max(totalPages, 1)}
      </span>
      <button onClick={onNext} disabled={page >= totalPages - 1}
        className="p-1.5 rounded-lg border border-[#251913]/10 disabled:opacity-40 hover:bg-[#251913]/5 transition-colors">
        <ChevronRight size={16} />
      </button>
    </div>
  );
}

export function StatCard({ label, value, icon, subtext, accent = false }: {
  label: string; value: string | number;
  icon: ReactNode; subtext: string; accent?: boolean;
}) {
  return (
    <div className="bg-card rounded-2xl p-6 shadow-ambient border border-[#e0c0b1]/20 hover:border-[#f97316]/30 transition-all group">
      <div className={`w-12 h-12 rounded-2xl flex items-center justify-center mb-4 group-hover:scale-110 transition-transform ${accent ? 'bg-[#f97316]/10 text-[#f97316]' : 'bg-[#251913]/5 text-[#251913]'
        }`}>
        {icon}
      </div>
      <div className="font-display text-3xl font-bold text-[#251913] leading-none">{value}</div>
      <div className="text-sm font-bold text-[#251913] mt-2 uppercase tracking-wide">{label}</div>
      <div className="text-xs font-medium text-[#8c7164] mt-1">{subtext}</div>
    </div>
  );
}

export function ActionBtn({ label, onClick, variant = 'default', disabled = false }: {
  label: string; onClick: () => void;
  variant?: 'default' | 'danger' | 'success'; disabled?: boolean;
}) {
  const styles = {
    default: 'bg-[#251913]/5 text-[#251913] hover:bg-[#251913]/10',
    danger: 'bg-red-50 text-red-600 hover:bg-red-100',
    success: 'bg-emerald-50 text-emerald-700 hover:bg-emerald-100',
  };
  return (
    <button onClick={onClick} disabled={disabled}
      className={`px-3 py-1 rounded-lg text-xs font-semibold transition-colors disabled:opacity-40 disabled:cursor-not-allowed ${styles[variant]}`}>
      {disabled ? '...' : label}
    </button>
  );
}

export function Th({ children }: { children: string }) {
  return (
    <th className="px-4 py-3 text-left text-xs font-bold text-[#8c7164] uppercase tracking-wide whitespace-nowrap">
      {children}
    </th>
  );
}

export function Td({ children, className = '' }: { children: ReactNode; className?: string }) {
  return <td className={`px-4 py-3 ${className}`}>{children}</td>;
}

export function SearchBar({
  value, onChange, placeholder = 'Search…',
}: {
  value: string;
  onChange: (v: string) => void;
  placeholder?: string;
}) {
  return (
    <div className="relative max-w-md">
      <Search size={14} className="absolute left-4 top-1/2 -translate-y-1/2 text-[#8c7164]" />
      <input
        type="text"
        value={value}
        onChange={e => onChange(e.target.value)}
        placeholder={placeholder}
        className="w-full pl-10 pr-10 py-2.5 text-sm font-medium rounded-xl border border-[#e0c0b1]/30 bg-card
                   focus:outline-none focus:ring-2 focus:ring-[#f97316]/20 placeholder:text-[#8c7164]/50 shadow-sm"
      />
      {value && (
        <button onClick={() => onChange('')}
          className="absolute right-3 top-1/2 -translate-y-1/2 text-[#8c7164] hover:text-[#f97316] transition-colors">
          <X size={16} />
        </button>
      )}
    </div>
  );
}

export function Loader({ label }: { label: string }) {
  return (
    <div className="py-16 text-center text-[#8c7164] text-sm">
      Loading {label}…
    </div>
  );
}

export function TableWrap({ children }: { children: ReactNode }) {
  return (
    <div className="overflow-x-auto rounded-[1.5rem] border border-[#e0c0b1]/20 bg-card shadow-ambient">
      <table className="w-full text-sm">{children}</table>
    </div>
  );
}
