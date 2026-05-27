// src/app/(dashboard)/owner/components/OwnerDashboardContent.tsx - Progressive Hydration Layout Interface
'use client';

import React, { useState, useEffect } from 'react';
import { ShieldAlert, Layers, Sparkles, TrendingUp, DollarSign } from 'lucide-react';
import { RealtimeAnalytics } from '@/components/analytics/RealtimeAnalytics';
import { useAuth } from '@/hooks/useAuth';
import { OwnerAnalyticsData } from '@/types/analytics';

interface MetricPayload {
  totalListings: number;
  activeRentalsCount: number;
  grossEarnings: number;
  platformFeesCollected: number;
}

export function OwnerDashboardContent() {
  const { user } = useAuth();
  const [metrics, setMetrics] = useState<MetricPayload | null>(null);
  const [analytics, setAnalytics] = useState<OwnerAnalyticsData | null>(null);
  const [loading, setLoading] = useState<boolean>(true);
  const [error, setError] = useState<string | null>(null);

  useEffect(() => {
    async function fetchMetricsAsyncPipeline() {
      try {
        setLoading(true);
        const res = await fetch('/api/owner/metrics');
        if (!res.ok) throw new Error('API server cluster failed to calculate metrics array');
        
        const json = await res.json();
        if (json.success) {
          setMetrics(json.metrics);
          setAnalytics(json.analytics);
        } else {
          throw new Error(json.error || 'Unknown aggregate conversion exception');
        }
      } catch (err: any) {
        setError(err.message || 'Connection timeout handling server dashboard metrics data');
      } finally {
        setLoading(false);
      }
    }
    fetchMetricsAsyncPipeline();
  }, []);

  if (loading) return <MetricSkeletonGrid />;

  if (error) {
    return (
      <div className="p-8 bg-status-danger-bg rounded-[2rem] border border-status-error-border/20 flex flex-col items-center gap-4 text-center max-w-xl mx-auto">
        <ShieldAlert className="w-12 h-12 text-status-danger-text animate-pulse" />
        <div className="space-y-1">
          <h4 className="text-base font-black text-text-primary tracking-tight">Metrics Engine Offline</h4>
          <p className="text-xs text-text-secondary font-medium leading-relaxed">{error}</p>
        </div>
      </div>
    );
  }

  return (
    <div className="space-y-10 animate-in fade-in duration-300">
      {/* 4 basic KPI cards */}
      <div className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-4 gap-6">
        <MetricDisplayCard title="Active Listings" value={metrics?.totalListings || 0} icon={<Layers className="w-5 h-5" />} description="Published market units" />
        <MetricDisplayCard title="Live Orders" value={metrics?.activeRentalsCount || 0} icon={<Sparkles className="w-5 h-5" />} description="Active gear handshakes" />
        <MetricDisplayCard title="Gross Vol" value={`₹${(metrics?.grossEarnings || 0).toLocaleString('en-IN')}`} icon={<TrendingUp className="w-5 h-5" />} description="Total ledger value processed" />
        <MetricDisplayCard title="Net Yield" value={`₹${((metrics?.grossEarnings || 0) - (metrics?.platformFeesCollected || 0)).toLocaleString('en-IN')}`} icon={<DollarSign className="w-5 h-5" />} description="Net wallet cash available" />
      </div>

      {/* Visual Chart Component */}
      {analytics && user && (
        <div className="pt-2">
          <RealtimeAnalytics ownerId={user.id} initialStats={analytics} />
        </div>
      )}
    </div>
  );
}

function MetricDisplayCard({ title, value, icon, description }: { title: string; value: string | number; icon: React.ReactNode; description: string }) {
  return (
    <div className="bg-surface-lowest p-6 rounded-[2rem] border border-border-subtle/40 shadow-sm space-y-4 hover:shadow-md transition-shadow">
      <div className="flex items-center justify-between">
        <span className="text-[10px] font-black uppercase tracking-widest text-text-muted">{title}</span>
        <div className="w-9 h-9 bg-brand-selected text-brand-primary rounded-xl flex items-center justify-center border border-brand-selected-border/20">{icon}</div>
      </div>
      <div className="space-y-1">
        <h3 className="text-3xl font-black text-text-primary tracking-tight">{value}</h3>
        <p className="text-[10px] font-semibold text-text-secondary leading-normal">{description}</p>
      </div>
    </div>
  );
}

function MetricSkeletonGrid() {
  return (
    <div className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-4 gap-6 animate-pulse">
      {[...Array(4)].map((_, i) => (
        <div key={i} className="bg-surface-lowest h-40 rounded-[2rem] border border-border-subtle/30 p-6 flex flex-col justify-between">
          <div className="flex justify-between items-center">
            <div className="w-24 h-3.5 bg-surface-subtle rounded-md" />
            <div className="w-9 h-9 bg-surface-subtle rounded-xl" />
          </div>
          <div className="space-y-2">
            <div className="w-20 h-8 bg-surface-subtle rounded-lg" />
            <div className="w-32 h-3 bg-surface-subtle rounded-md" />
          </div>
        </div>
      ))}
    </div>
  );
}
