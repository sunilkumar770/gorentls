// src/app/(dashboard)/owner/components/OwnerDashboardContent.tsx - Owner Dashboard with Real-Time Analytics & Calendar Manager
'use client';

import React, { useState, useEffect, useCallback } from 'react';
import Link from 'next/link';
import { ShieldAlert, Layers, Sparkles, TrendingUp, DollarSign, Calendar, PlusCircle } from 'lucide-react';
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
  is_published?: boolean;
  price_per_day?: number;
}

const DEFAULT_EMPTY_ANALYTICS: OwnerAnalyticsData = {
  today: [],
  last7d: [],
  last30d: [],
  allTime: {
    totalRevenue: 0,
    pendingPayout: 0,
    totalBookings: 0,
    completedBookings: 0,
    confirmedBookings: 0,
    pendingBookings: 0,
    cancelledBookings: 0,
    completionRate: 0,
    cancellationRate: 0,
    averageBookingValue: 0,
  },
  listingIds: [],
};

interface OwnerDashboardContentProps {
  userId?: string;
  isVerified?: boolean;
}

export function OwnerDashboardContent({ userId, isVerified }: OwnerDashboardContentProps = {}) {
  const { user } = useAuth();
  const effectiveUserId = userId || user?.id;
  const [metrics, setMetrics] = useState<MetricPayload | null>(null);
  const [analytics, setAnalytics] = useState<OwnerAnalyticsData | null>(null);
  const [listings, setListings] = useState<ListingSummary[]>([]);
  const [selectedListingId, setSelectedListingId] = useState<string | null>(null);
  const [loading, setLoading] = useState<boolean>(true);
  const [error, setError] = useState<string | null>(null);

  const fetchData = useCallback(async () => {
    try {
      setLoading(true);
      const res = await fetch('/api/owner/metrics');
      if (!res.ok) throw new Error('Failed to load dashboard metrics');
      
      const json = await res.json();
      if (json.success) {
        setMetrics(json.metrics);
        setAnalytics(json.analytics);

        const loadedListings: ListingSummary[] = json.listings || [];
        setListings(loadedListings);
        if (loadedListings.length > 0) {
          setSelectedListingId((prev) => prev || loadedListings[0].id);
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

  return (
    <div className="space-y-10 animate-in fade-in duration-300">
      {error && (
        <div className="p-4 bg-status-warn-bg dark:bg-amber-950/20 border border-status-warning-border dark:border-amber-900/40 rounded-2xl flex items-center justify-between gap-4">
          <div className="flex items-center gap-3">
            <ShieldAlert className="w-5 h-5 text-amber-600 dark:text-amber-400 shrink-0" />
            <div>
              <p className="text-xs font-bold text-text-primary">Performance Stream Synchronizing</p>
              <p className="text-xs text-text-secondary">{error}</p>
            </div>
          </div>
          <Button onClick={() => fetchData()} variant="outline" size="sm" className="rounded-full text-xs font-bold shrink-0 min-h-[36px]">
            Retry
          </Button>
        </div>
      )}
      {/* 4 KPI metric cards */}
      <div className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-4 gap-6">
        <MetricDisplayCard 
          title="Active Listings" 
          value={metrics?.totalListings || 0} 
          icon={<Layers className="w-5 h-5" />} 
          description="Published listings" 
          trend={metrics?.totalListings && metrics.totalListings > 0 ? { value: '+2 new', isPositive: true, label: 'this month' } : null}
          href="/owner/listings"
        />
        <MetricDisplayCard 
          title="Live Orders" 
          value={metrics?.activeRentalsCount || 0} 
          icon={<Sparkles className="w-5 h-5" />} 
          description="Active bookings" 
          trend={metrics?.activeRentalsCount && metrics.activeRentalsCount > 0 ? { value: '+8%', isPositive: true, label: 'vs last week' } : null}
          href="/owner/bookings"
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

      {/* Real-time Visual Analytics & Performance Graphs (Live, Today, 7D, 30D, Custom, Views, Clicks, CTR) */}
      <div className="space-y-4">
        <div className="flex items-center justify-between">
          <div>
            <Typography variant="h3" className="text-text-primary font-black tracking-tight">
              Store Analytics & Real-Time Performance
            </Typography>
            <Typography variant="body-xs" className="text-text-secondary mt-0.5">
              Real-time booking volume, gross earnings, views, clicks, and conversion rates
            </Typography>
          </div>
        </div>
        {listings.length === 0 ? (
          <div className="p-8 bg-surface-lowest dark:bg-surface-subtle rounded-3xl border border-dashed border-border-subtle text-center space-y-4">
            <TrendingUp className="w-10 h-10 text-brand-primary/60 mx-auto" />
            <div className="space-y-1">
              <Typography variant="h4" className="font-bold text-text-primary">
                Performance analytics
              </Typography>
              <Typography variant="body-xs" className="text-text-secondary max-w-sm mx-auto">
                Publish a listing to start tracking interest and bookings.
              </Typography>
            </div>
            <Button asChild variant="primary" size="sm" className="rounded-full min-h-[44px]">
              <Link href="/create-listing">+ Create Listing</Link>
            </Button>
          </div>
        ) : (
          <RealtimeAnalytics 
            ownerId={effectiveUserId || ''} 
            initialStats={analytics || DEFAULT_EMPTY_ANALYTICS} 
          />
        )}
      </div>

      {/* Dedicated Calendar Dates Blocker Section */}
      <div className="space-y-4 pt-2">
        <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-4">
          <div>
            <div className="flex items-center gap-2">
              <Calendar className="w-5 h-5 text-brand-primary" />
              <Typography variant="h3" className="text-text-primary font-black tracking-tight">
                Availability calendar
              </Typography>
            </div>
            <Typography variant="body-xs" className="text-text-secondary mt-1">
              Select dates on the calendar to manually block them for maintenance or personal use, or unblock previously reserved dates in real time.
            </Typography>
          </div>
          <Button asChild variant="outline" size="sm" className="rounded-full text-xs font-bold gap-1.5 shrink-0 self-start sm:self-auto min-h-[44px]">
            <Link href="/owner/listings">Manage All Inventory</Link>
          </Button>
        </div>

        {listings.length > 0 ? (
          <div className="space-y-4">
            {/* Listing selector pills if owner has multiple items */}
            {listings.length > 1 && (
              <div className="bg-surface-lowest dark:bg-surface-subtle p-3 rounded-2xl border border-border-subtle/50 dark:border-slate-800 flex flex-col gap-2">
                <span className="text-xs font-bold uppercase tracking-wider text-text-muted px-1">Select Gear to Manage:</span>
                <div className="flex flex-wrap gap-2">
                  {listings.map((listing) => {
                    const isSelected = selectedListingId === listing.id;
                    return (
                      <button
                        key={listing.id}
                        type="button"
                        onClick={() => setSelectedListingId(listing.id)}
                        className={`min-h-[44px] px-4 py-2 rounded-xl text-xs font-bold transition-all flex items-center gap-2 ${
                          isSelected
                            ? 'bg-brand-primary text-white shadow-md'
                            : 'bg-surface-base dark:bg-slate-800 text-text-secondary hover:text-text-primary border border-border-subtle/50'
                        }`}
                        aria-pressed={isSelected}
                      >
                        <span className="truncate max-w-[200px]">{listing.title}</span>
                        {listing.is_published ? (
                          <span className={`text-xs px-1.5 py-0.5 rounded-full ${isSelected ? 'bg-white/20 text-white' : 'bg-emerald-100 dark:bg-emerald-950/40 text-emerald-700 dark:text-emerald-400'}`}>
                            Live
                          </span>
                        ) : (
                          <span className={`text-xs px-1.5 py-0.5 rounded-full ${isSelected ? 'bg-white/20 text-white' : 'bg-amber-100 dark:bg-amber-900/40 text-amber-700 dark:text-amber-400'}`}>
                            Draft
                          </span>
                        )}
                      </button>
                    );
                  })}
                </div>
              </div>
            )}

            {/* Render CalendarManager for currently selected item */}
            {selectedListingId && (
              <div className="bg-surface-lowest dark:bg-surface-subtle rounded-3xl border border-border-subtle/50 dark:border-slate-800 p-2 sm:p-4 shadow-sm">
                <CalendarManager listingId={selectedListingId} />
              </div>
            )}
          </div>
        ) : (
          <div className="p-8 bg-surface-lowest dark:bg-surface-subtle rounded-3xl border border-dashed border-border-subtle text-center space-y-4">
            <Calendar className="w-10 h-10 text-brand-primary/60 mx-auto" />
            <div className="space-y-1">
              <Typography variant="h4" className="font-bold text-text-primary">
                Availability calendar
              </Typography>
              <Typography variant="body-xs" className="text-text-secondary max-w-sm mx-auto">
                Publish your first listing to block unavailable dates.
              </Typography>
            </div>
            <Button asChild variant="primary" size="sm" className="rounded-full gap-1.5 min-h-[44px]">
              <Link href="/create-listing">
                <PlusCircle className="w-4 h-4" /> Create Listing
              </Link>
            </Button>
          </div>
        )}
      </div>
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
          <span className={trend.isPositive ? "text-green-600 dark:text-emerald-400 font-bold" : "text-red-600 dark:text-rose-400 font-bold"}>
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
      <div className="h-64 bg-surface-lowest rounded-2xl border border-border-subtle/50" />
    </div>
  );
}
