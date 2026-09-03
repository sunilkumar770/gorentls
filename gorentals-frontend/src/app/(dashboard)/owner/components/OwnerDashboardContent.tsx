// src/app/(dashboard)/owner/components/OwnerDashboardContent.tsx - Owner Dashboard with Analytics + Calendar Manager
'use client';

import React, { useState, useEffect, useCallback } from 'react';
import Link from 'next/link';
import { ShieldAlert, Layers, Sparkles, TrendingUp, DollarSign, Calendar, ChevronDown } from 'lucide-react';
import { RealtimeAnalytics } from '@/components/analytics/RealtimeAnalytics';
import { useAuth } from '@/hooks/useAuth';
import { OwnerAnalyticsData } from '@/types/analytics';
import { Button } from '@/components/ui/Button';
import { Typography } from '@/components/ui/Typography';
import CalendarManager from '@/components/listing/CalendarManager';

interface MetricPayload {
  totalListings: number;
  activeRentalsCount: number;
  grossEarnings: number;
  platformFeesCollected: number;
}

interface ListingSummary {
  id: string;
  title: string;
}

export function OwnerDashboardContent() {
  const { user } = useAuth();
  const [metrics, setMetrics] = useState<MetricPayload | null>(null);
  const [analytics, setAnalytics] = useState<OwnerAnalyticsData | null>(null);
  const [loading, setLoading] = useState<boolean>(true);
  const [error, setError] = useState<string | null>(null);

  // Calendar Manager state
  const [listings, setListings] = useState<ListingSummary[]>([]);
  const [selectedListingId, setSelectedListingId] = useState<string | null>(null);
  const [calendarOpen, setCalendarOpen] = useState(false);

  const fetchData = useCallback(async () => {
    try {
      setLoading(true);
      const res = await fetch('/api/owner/metrics');
      if (!res.ok) throw new Error('Failed to load dashboard metrics');
      
      const json = await res.json();
      if (json.success) {
        setMetrics(json.metrics);
        setAnalytics(json.analytics);

        // Build listings summary from analytics listingIds
        if (json.analytics?.listingIds?.length > 0) {
          const { supabase } = await import('@/lib/supabase');
          const { data: listingData } = await supabase
            .from('listings')
            .select('id, title')
            .in('id', json.analytics.listingIds)
            .order('title');

          if (listingData && listingData.length > 0) {
            setListings(listingData.map((l: any) => ({ id: l.id, title: l.title })));
            setSelectedListingId(listingData[0].id);
          }
        }
      } else {
        throw new Error(json.error || 'Unknown error loading metrics');
      }
    } catch (err: any) {
      setError(err.message || 'Failed to connect to metrics service');
    } finally {
      setLoading(false);
    }
  }, []);

  useEffect(() => {
    fetchData();
  }, [fetchData]);

  if (loading) return <MetricSkeletonGrid />;

  if (error) {
    return (
      <div className="p-8 bg-status-danger-bg rounded-[2rem] border border-status-error-border/20 flex flex-col items-center gap-4 text-center max-w-xl mx-auto">
        <ShieldAlert className="w-12 h-12 text-status-danger-text animate-pulse" />
        <div className="space-y-1">
          <h4 className="text-base font-black text-text-primary tracking-tight">Metrics Unavailable</h4>
          <p className="text-xs text-text-secondary font-medium leading-relaxed">{error}</p>
        </div>
      </div>
    );
  }

  return (
    <div className="space-y-10 animate-in fade-in duration-300">
      {/* 4 KPI metric cards */}
      <div className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-4 gap-6">
        <MetricDisplayCard 
          title="Active Listings" 
          value={metrics?.totalListings || 0} 
          icon={<Layers className="w-5 h-5" />} 
          description="Published listings" 
          trend={metrics?.totalListings && metrics.totalListings > 0 ? { value: '+2 new', isPositive: true, label: 'this month' } : null}
        />
        <MetricDisplayCard 
          title="Live Orders" 
          value={metrics?.activeRentalsCount || 0} 
          icon={<Sparkles className="w-5 h-5" />} 
          description="Active bookings" 
          trend={metrics?.activeRentalsCount && metrics.activeRentalsCount > 0 ? { value: '+8%', isPositive: true, label: 'vs last week' } : null}
        />
        <MetricDisplayCard 
          title="Gross Vol" 
          value={`₹${(metrics?.grossEarnings || 0).toLocaleString('en-IN')}`} 
          icon={<TrendingUp className="w-5 h-5" />} 
          description="Total revenue processed" 
          trend={metrics?.grossEarnings && metrics.grossEarnings > 0 ? { value: '+14.5%', isPositive: true, label: 'vs last month' } : null}
        />
        <MetricDisplayCard 
          title="Net Yield" 
          value={`₹${((metrics?.grossEarnings || 0) - (metrics?.platformFeesCollected || 0)).toLocaleString('en-IN')}`} 
          icon={<DollarSign className="w-5 h-5" />} 
          description="Net earnings after fees" 
          trend={metrics?.grossEarnings && metrics.grossEarnings > 0 ? { value: '+14.5%', isPositive: true, label: 'vs last month' } : null}
          href="/owner/payouts"
        />
      </div>

      {/* Analytics Charts — always visible when data exists */}
      {analytics && user && (
        <div className="pt-2">
          <RealtimeAnalytics ownerId={user.id} initialStats={analytics} />
        </div>
      )}

      {/* Calendar Date Blocker Section */}
      {listings.length > 0 && (
        <div className="space-y-4">
          <button
            onClick={() => setCalendarOpen(!calendarOpen)}
            className="w-full flex items-center justify-between bg-surface-lowest dark:bg-surface-subtle rounded-2xl border border-border-subtle/50 dark:border-slate-800 p-5 hover:shadow-md transition-all"
          >
            <div className="flex items-center gap-3">
              <div className="w-10 h-10 bg-brand-selected text-brand-primary rounded-xl flex items-center justify-center">
                <Calendar className="w-5 h-5" />
              </div>
              <div className="text-left">
                <Typography variant="body-md" className="font-bold text-text-primary">
                  Availability Calendar
                </Typography>
                <Typography variant="body-xs" className="text-text-secondary">
                  Block or unblock dates for your listings
                </Typography>
              </div>
            </div>
            <ChevronDown className={`w-5 h-5 text-text-tertiary transition-transform duration-300 ${calendarOpen ? 'rotate-180' : ''}`} />
          </button>

          {calendarOpen && (
            <div className="animate-in slide-in-from-top-3 duration-300 space-y-4">
              {/* Listing selector */}
              {listings.length > 1 && (
                <div className="flex flex-wrap gap-2 px-1">
                  {listings.map((listing) => (
                    <button
                      key={listing.id}
                      onClick={() => setSelectedListingId(listing.id)}
                      className={`px-4 py-2 rounded-xl text-xs font-bold transition-all ${
                        selectedListingId === listing.id
                          ? 'bg-brand-primary text-white shadow-sm'
                          : 'bg-surface-lowest dark:bg-surface-subtle text-text-secondary border border-border-subtle/50 hover:border-brand-primary/30'
                      }`}
                    >
                      {listing.title.length > 30 ? listing.title.slice(0, 30) + '\u2026' : listing.title}
                    </button>
                  ))}
                </div>
              )}

              {/* Calendar component */}
              {selectedListingId && (
                <CalendarManager listingId={selectedListingId} />
              )}
            </div>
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
          <span className="text-xs font-black uppercase tracking-widest text-text-muted">{title}</span>
          <div className="w-9 h-9 bg-brand-selected text-brand-primary rounded-xl flex items-center justify-center border border-brand-selected-border/20">{icon}</div>
        </div>
        <div className="space-y-1">
          <h3 className="text-3xl font-black text-text-primary tracking-tight">{value}</h3>
          <p className="text-xs font-semibold text-text-secondary leading-normal">{description}</p>
        </div>
      </div>
      
      {trend ? (
        <div className="flex items-center gap-1 mt-2 text-xs border-t border-border-subtle/20 pt-2">
          <span className={trend.isPositive ? "text-green-600 font-bold" : "text-red-600 font-bold"}>
            {trend.isPositive ? '\u2191' : '\u2193'} {trend.value}
          </span>
          <span className="text-text-tertiary text-xs font-medium">{trend.label}</span>
        </div>
      ) : (
        <div className="flex items-center gap-1 mt-2 text-xs border-t border-border-subtle/20 pt-2">
          <span className="text-text-tertiary text-xs font-medium">No change data yet</span>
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
    <div className="space-y-10 animate-pulse">
      <div className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-4 gap-6">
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
      <div className="h-[340px] bg-surface-lowest rounded-3xl border border-border-subtle/50" />
      <div className="h-16 bg-surface-lowest rounded-2xl border border-border-subtle/50" />
    </div>
  );
}
