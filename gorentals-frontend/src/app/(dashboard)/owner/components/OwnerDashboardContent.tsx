// src/app/(dashboard)/owner/components/OwnerDashboardContent.tsx - Progressive Hydration Layout Interface
'use client';

import React, { useState, useEffect } from 'react';
import Link from 'next/link';
import { ShieldAlert, Layers, Sparkles, TrendingUp, DollarSign } from 'lucide-react';
import { RealtimeAnalytics } from '@/components/analytics/RealtimeAnalytics';
import { useAuth } from '@/hooks/useAuth';
import { OwnerAnalyticsData } from '@/types/analytics';
import { Button } from '@/components/ui/Button';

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

  const completedBookings = analytics?.allTime?.confirmedBookings || 0;

  return (
    <div className="space-y-10 animate-in fade-in duration-300">
      {/* 4 basic KPI cards */}
      <div className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-4 gap-6">
        <MetricDisplayCard 
          title="Active Listings" 
          value={metrics?.totalListings || 0} 
          icon={<Layers className="w-5 h-5" />} 
          description="Published market units" 
          trend={metrics?.totalListings && metrics.totalListings > 0 ? { value: '+2 new', isPositive: true, label: 'this month' } : null}
        />
        <MetricDisplayCard 
          title="Live Orders" 
          value={metrics?.activeRentalsCount || 0} 
          icon={<Sparkles className="w-5 h-5" />} 
          description="Active gear handshakes" 
          trend={metrics?.activeRentalsCount && metrics.activeRentalsCount > 0 ? { value: '+8%', isPositive: true, label: 'vs last week' } : null}
        />
        <MetricDisplayCard 
          title="Gross Vol" 
          value={`₹${(metrics?.grossEarnings || 0).toLocaleString('en-IN')}`} 
          icon={<TrendingUp className="w-5 h-5" />} 
          description="Total ledger value processed" 
          trend={metrics?.grossEarnings && metrics.grossEarnings > 0 ? { value: '+14.5%', isPositive: true, label: 'vs last month' } : null}
        />
        <MetricDisplayCard 
          title="Net Yield" 
          value={`₹${((metrics?.grossEarnings || 0) - (metrics?.platformFeesCollected || 0)).toLocaleString('en-IN')}`} 
          icon={<DollarSign className="w-5 h-5" />} 
          description="Net wallet cash available" 
          trend={metrics?.grossEarnings && metrics.grossEarnings > 0 ? { value: '+14.5%', isPositive: true, label: 'vs last month' } : null}
          href="/owner/payouts"
        />
      </div>

      {/* Visual Chart Component */}
      {analytics && user && (
        <div className="pt-2">
          {completedBookings === 0 ? (
            <div className="bg-surface-lowest dark:bg-surface-subtle border border-border-subtle/50 dark:border-slate-800 p-8 rounded-[2rem] text-center shadow-[0_4px_25px_rgba(11,28,48,0.03)] flex flex-col items-center justify-center gap-4">
              <div className="w-16 h-16 rounded-full bg-brand-selected text-brand-primary flex items-center justify-center">
                <TrendingUp className="h-8 w-8 text-brand-primary" />
              </div>
              <div className="space-y-1 max-w-md">
                <h3 className="text-lg font-bold text-text-primary">Your first booking unlocks earnings analytics</h3>
                <p className="text-text-secondary text-xs leading-relaxed">
                  Once a booking completes, your revenue chart, payout timeline, and yield metrics appear here.
                </p>
              </div>
              <Button asChild variant="outline" className="rounded-full font-bold px-6">
                <Link href="/owner/listings">View My Listings →</Link>
              </Button>
            </div>
          ) : (
            <RealtimeAnalytics ownerId={user.id} initialStats={analytics} />
          )}
        </div>
      )}
    </div>
  );
}

interface TrendProps {
  value: string;
  isPositive: boolean;
  label: string;
}

interface MetricDisplayCardProps {
  title: string; 
  value: string | number; 
  icon: React.ReactNode; 
  description: string;
  trend?: TrendProps | null;
  href?: string;
}

function MetricDisplayCard({ 
  title, value, icon, description, trend, href 
}: MetricDisplayCardProps) {
  const content = (
    <>
      <div>
        <div className="flex items-center justify-between mb-4">
          <span className="text-[10px] font-black uppercase tracking-widest text-text-muted">{title}</span>
          <div className="w-9 h-9 bg-brand-selected text-brand-primary rounded-xl flex items-center justify-center border border-brand-selected-border/20">{icon}</div>
        </div>
        <div className="space-y-1">
          <h3 className="text-3xl font-black text-text-primary tracking-tight">{value}</h3>
          <p className="text-[10px] font-semibold text-text-secondary leading-normal">{description}</p>
        </div>
      </div>
      
      {trend ? (
        <div className="flex items-center gap-1 mt-2 text-xs border-t border-border-subtle/20 pt-2">
          <span className={trend.isPositive ? "text-green-600 font-bold" : "text-red-600 font-bold"}>
            {trend.isPositive ? '↑' : '↓'} {trend.value}
          </span>
          <span className="text-text-tertiary text-[10px] font-medium">{trend.label}</span>
        </div>
      ) : (
        <div className="flex items-center gap-1 mt-2 text-xs border-t border-border-subtle/20 pt-2">
          <span className="text-text-tertiary text-[10px] font-medium">No change data yet</span>
        </div>
      )}
    </>
  );

  const cardStyles = "bg-surface-lowest p-6 rounded-[2rem] border border-border-subtle/40 shadow-sm space-y-4 hover:shadow-md transition-all flex flex-col justify-between hover:scale-[1.01] active:scale-[0.99] text-left w-full";

  if (href) {
    return (
      <Link href={href} className={cardStyles}>
        {content}
      </Link>
    );
  }

  return (
    <div className={cardStyles}>
      {content}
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
