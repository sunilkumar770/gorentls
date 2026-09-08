// src/app/(protected)/admin/page.tsx
'use client';

import { useState, useEffect, useCallback, useRef, Suspense } from 'react';
import type { ReactNode } from 'react';
import dynamic from 'next/dynamic';
import { supabase } from '@/lib/supabase';
import {
  Shield, Users, Package, TrendingUp,
  Building2, BookOpen, RefreshCw, ClipboardList,
  CreditCard, Coins, Banknote, ShieldCheck, ArrowLeft,
  Star
} from 'lucide-react';
import {
  adminService,
  type AdminStats,
} from '@/services/admin';
import { useAuth } from '@/hooks/useAuth';
import { useRouter, useSearchParams } from 'next/navigation';
import { Loader } from './components/shared';

type Tab = 'overview' | 'users' | 'owners' | 'listings' | 'bookings' | 'payouts' | 'ledger' | 'payout-accounts' | 'audit' | 'kyc' | 'kyc-stores' | 'reviews' | 'reconciliation';

// ─── Dynamic Tab Imports to minimize main JS bundle overhead ───

const OverviewTab = dynamic(() => import('./components/OverviewTab'), {
  loading: () => <Loader label="overview stats" />,
  ssr: false,
});
const ReconciliationTab = dynamic(() => import('./components/ReconciliationTab'), {
  loading: () => <Loader label="reconciliation portal" />,
  ssr: false,
});
const ReviewsTab = dynamic(() => import('./components/ReviewsTab'), {
  loading: () => <Loader label="reviews moderation portal" />,
  ssr: false,
});
const UsersTab = dynamic(() => import('./components/UsersTab'), {
  loading: () => <Loader label="users portal" />,
  ssr: false,
});
const OwnersTab = dynamic(() => import('./components/OwnersTab'), {
  loading: () => <Loader label="owners portal" />,
  ssr: false,
});
const UserKYCTab = dynamic(() => import('./kyc/page'), {
  loading: () => <Loader label="user KYC verifications" />,
  ssr: false,
});
const StoreKYCTab = dynamic(() => import('./kyc-stores/page'), {
  loading: () => <Loader label="store KYC verifications" />,
  ssr: false,
});
const ListingsTab = dynamic(() => import('./components/ListingsTab'), {
  loading: () => <Loader label="listings catalog" />,
  ssr: false,
});
const BookingsTab = dynamic(() => import('./components/BookingsTab'), {
  loading: () => <Loader label="bookings register" />,
  ssr: false,
});
const PayoutsTab = dynamic(() => import('./components/PayoutsTab'), {
  loading: () => <Loader label="payout distributions" />,
  ssr: false,
});
const LedgerTab = dynamic(() => import('./components/LedgerTab'), {
  loading: () => <Loader label="ledger book" />,
  ssr: false,
});
const PayoutAccountsTab = dynamic(() => import('./components/PayoutAccountsTab'), {
  loading: () => <Loader label="owner payout details" />,
  ssr: false,
});
const AuditLogTab = dynamic(() => import('./components/AuditLogTab'), {
  loading: () => <Loader label="administrative audit logs" />,
  ssr: false,
});

function AdminDashboard() {
  const { user, isLoading: authLoading, isAdmin } = useAuth();
  const router = useRouter();
  const searchParams = useSearchParams();
  const [activeTab, setActiveTab] = useState<Tab>('overview');
  const [stats, setStats] = useState<AdminStats | null>(null);
  const [statsLoading, setStatsLoading] = useState(true);
  const [statsError, setStatsError] = useState(false);
  const [payoutTrigger, setPayoutTrigger] = useState(0);

  // Sync tab state with query parameter if present
  useEffect(() => {
    const queryTab = searchParams.get('tab') as Tab;
    if (queryTab && ['overview', 'users', 'owners', 'kyc', 'kyc-stores', 'listings', 'bookings', 'payouts', 'ledger', 'payout-accounts', 'audit', 'reviews', 'reconciliation'].includes(queryTab)) {
      setActiveTab(queryTab);
    }
  }, [searchParams]);

  useEffect(() => {
    if (!authLoading && (!user || !isAdmin)) {
      router.push('/login?from=/admin');
    }
  }, [authLoading, user, isAdmin, router]);

  const loadStats = useCallback(() => {
    if (!isAdmin) return;
    setStatsLoading(true);
    setStatsError(false);
    adminService.getStats()
      .then(d => setStats(d))
      .catch(() => setStatsError(true))
      .finally(() => setStatsLoading(false));
  }, [isAdmin]);

  useEffect(() => {
    if (isAdmin) loadStats();
  }, [isAdmin, loadStats]);

  const loadStatsRef = useRef(loadStats);
  useEffect(() => { loadStatsRef.current = loadStats; }, [loadStats]);

  useEffect(() => {
    if (!isAdmin) return;

    const channel = supabase
      .channel('realtime:admin_dashboard_stats')
      .on(
        'postgres_changes',
        { event: '*', schema: 'public', table: 'listings' },
        () => { loadStatsRef.current(); }
      )
      .on(
        'postgres_changes',
        { event: '*', schema: 'public', table: 'bookings' },
        () => { loadStatsRef.current(); }
      )
      .on(
        'postgres_changes',
        { event: '*', schema: 'public', table: 'users' },
        () => { loadStatsRef.current(); }
      )
      .on(
        'postgres_changes',
        { event: '*', schema: 'public', table: 'user_profiles' },
        () => { loadStatsRef.current(); }
      )
      .on(
        'postgres_changes',
        { event: '*', schema: 'public', table: 'payouts' },
        () => { loadStatsRef.current(); }
      )
      .subscribe();

    return () => {
      supabase.removeChannel(channel);
    };
  }, [isAdmin]);

  const handlePayoutAltered = useCallback(() => {
    setPayoutTrigger(prev => prev + 1);
    loadStats();
  }, [loadStats]);

  if (authLoading || !user || !isAdmin) {
    return (
      <div className="min-h-screen flex items-center justify-center">
        <div className="animate-spin rounded-full h-8 w-8 border-b-2 border-brand-600"></div>
      </div>
    );
  }

  const tabs: { id: Tab; label: string; icon: ReactNode }[] = [
    { id: 'overview',        label: 'Overview',        icon: <TrendingUp size={15} /> },
    { id: 'users',           label: 'Users',           icon: <Users size={15} /> },
    { id: 'owners',          label: 'Owners',          icon: <Building2 size={15} /> },
    { id: 'kyc',             label: 'User KYC',        icon: <ShieldCheck size={15} /> },
    { id: 'kyc-stores',      label: 'Store KYC',       icon: <Building2 size={15} /> },
    { id: 'listings',        label: 'Listings',        icon: <Package size={15} /> },
    { id: 'bookings',        label: 'Bookings',        icon: <BookOpen size={15} /> },
    { id: 'reviews',         label: 'Reviews',         icon: <Star size={15} /> },
    { id: 'payouts',         label: 'Payouts Log',     icon: <Banknote size={15} /> },
    { id: 'ledger',          label: 'Ledger Audit',    icon: <Coins size={15} /> },
    { id: 'payout-accounts', label: 'Payout Accs',     icon: <CreditCard size={15} /> },
    { id: 'reconciliation',  label: 'Gateway Reconcile', icon: <RefreshCw size={15} /> },
    { id: 'audit',           label: 'Audit Log',       icon: <ClipboardList size={15} /> },
  ];

  return (
    <div className="max-w-7xl mx-auto px-4 py-8 space-y-6">

      {/* Header */}
      <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-4 pt-4">
        <div className="flex items-center gap-4">
          <button
            onClick={() => router.push('/')}
            aria-label="Back to home"
            className="flex h-11 w-11 shrink-0 items-center justify-center rounded-xl border border-border-subtle bg-surface-lowest text-text-secondary hover:text-text-primary hover:bg-surface-subtle transition-colors"
          >
            <ArrowLeft className="w-5 h-5" />
          </button>
          <div className="w-12 h-12 bg-brand-primary rounded-2xl flex items-center justify-center shadow-md">
            <Shield size={24} className="text-text-inverse" />
          </div>
          <div>
            <h1 className="font-display text-3xl sm:text-4xl font-bold text-text-primary tracking-tight">Control Center</h1>
            <p className="text-xs font-bold text-text-muted uppercase tracking-widest mt-1">System-wide Authority</p>
          </div>
        </div>
        <div className="flex items-center gap-2">
          <button onClick={() => router.push('/admin/kyc-review')}
            title="Go to KYC Review Queue"
            className="flex items-center gap-2 px-4 py-3 rounded-2xl bg-surface-lowest shadow-sm hover:bg-surface-subtle transition-all border border-border-subtle font-bold text-xs text-brand-primary uppercase tracking-wider">
            <ClipboardList size={15} /> KYC Queue
          </button>
          <button onClick={loadStats}
            title="Refresh all data"
            aria-label="Refresh all data"
            className="p-3 rounded-2xl bg-surface-lowest shadow-sm hover:bg-surface-subtle transition-all border border-border-subtle text-text-secondary hover:text-text-primary">
            <RefreshCw size={18} />
          </button>
        </div>
      </div>

      {/* Tab Bar */}
      <div className="flex gap-2 bg-surface-lowest border border-border-subtle p-2 rounded-[2rem] shadow-sm overflow-x-auto scrollbar-hide scroll-fade-right">
        {tabs.map(t => (
          <button key={t.id} onClick={() => setActiveTab(t.id)}
            className={`flex items-center gap-2 px-6 py-3 rounded-2xl text-xs font-bold uppercase tracking-wider whitespace-nowrap transition-all ${activeTab === t.id
                ? 'bg-brand-primary text-text-inverse shadow-sm scale-[1.02]'
                : 'text-text-secondary hover:text-text-primary hover:bg-surface-subtle'
              }`}>
            {t.icon} {t.label}
          </button>
        ))}
      </div>

      {/* Tab Content */}
      <div className="min-h-[400px]">
        {activeTab === 'overview' && (
          statsLoading ? <Loader label="stats" /> :
            statsError ? (
              <div className="py-16 text-center space-y-3">
                <p className="text-red-500 text-sm">Failed to load stats. Make sure your connection is active and Supabase is online.</p>
                <button onClick={loadStats}
                   className="px-4 py-2 text-sm font-semibold bg-[#f97316] text-white rounded-xl hover:bg-[#ea6b0e] transition-colors">
                  Retry
                </button>
              </div>
            ) :
              stats ? <OverviewTab stats={stats} onRetry={loadStats} /> : null
        )}
        {activeTab === 'users'           && <UsersTab />}
        {activeTab === 'owners'          && <OwnersTab />}
        {activeTab === 'kyc'             && <UserKYCTab />}
        {activeTab === 'kyc-stores'      && <StoreKYCTab />}
        {activeTab === 'listings'        && <ListingsTab />}
        {activeTab === 'bookings'        && <BookingsTab />}
        {activeTab === 'reviews'         && <ReviewsTab />}
        {activeTab === 'payouts'         && <PayoutsTab payoutTrigger={payoutTrigger} onPayoutAltered={handlePayoutAltered} />}
        {activeTab === 'ledger'          && <LedgerTab payoutTrigger={payoutTrigger} />}
        {activeTab === 'payout-accounts' && <PayoutAccountsTab onPayoutAltered={handlePayoutAltered} />}
        {activeTab === 'reconciliation'  && <ReconciliationTab />}
        {activeTab === 'audit'           && <AuditLogTab />}
      </div>

    </div>
  );
}

export default function AdminDashboardPage() {
  return (
    <Suspense fallback={
      <div className="min-h-screen flex items-center justify-center">
        <div className="animate-spin rounded-full h-8 w-8 border-b-2 border-brand-600"></div>
      </div>
    }>
      <AdminDashboard />
    </Suspense>
  );
}
