// src/app/(protected)/admin/components/OverviewTab.tsx
'use client';

import React from 'react';
import { Users, Package, BookOpen, TrendingUp, AlertCircle, Building2, CheckCircle2, RefreshCw } from 'lucide-react';
import type { AdminStats } from '@/services/admin';
import { formatCurrency } from '@/lib/utils';
import { StatCard } from './shared';

interface OverviewTabProps {
  stats: AdminStats;
  onRetry: () => void;
}

export default function OverviewTab({ stats, onRetry }: OverviewTabProps) {
  return (
    <div className="space-y-4">
      <div className="grid grid-cols-2 lg:grid-cols-4 gap-4">
        <StatCard label="Total Users" value={stats.totalUsers}
          icon={<Users size={20} />}
          subtext={`${stats.totalOwners} Owners · ${stats.totalRenters} Renters`} />
        <StatCard label="Total Listings" value={stats.totalListings}
          icon={<Package size={20} />}
          subtext={`${stats.pendingListings} Pending · ${stats.activeListings} Active`} />
        <StatCard label="Total Bookings" value={stats.totalBookings}
          icon={<BookOpen size={20} />}
          subtext={`${stats.activeBookings} Active · ${stats.completedBookings} Completed`} />
        <StatCard label="Platform Revenue" value={formatCurrency(stats.totalRevenue)}
          icon={<TrendingUp size={20} />}
          subtext={`Commission: ${formatCurrency(stats.platformCommission)}`}
          accent />
      </div>
      <div className="grid grid-cols-2 lg:grid-cols-3 gap-4">
        <StatCard label="Pending KYC" value={stats.pendingKYC}
          icon={<AlertCircle size={20} />}
          subtext="Users awaiting identity verification" accent />
        <StatCard label="Pending Owner Verifications" value={stats.pendingOwnerVerifications}
          icon={<Building2 size={20} />}
          subtext="Owner accounts to review" />
        <StatCard label="Active Listings" value={stats.activeListings}
          icon={<CheckCircle2 size={20} />}
          subtext="Live and rentable on platform" />
      </div>
      <div className="flex justify-end">
        <button onClick={onRetry}
          className="flex items-center gap-1.5 text-xs text-[#8c7164] hover:text-[#251913] transition-colors">
          <RefreshCw size={12} /> Refresh stats
        </button>
      </div>
    </div>
  );
}
