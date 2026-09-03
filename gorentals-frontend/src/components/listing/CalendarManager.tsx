'use client';

import { useState, useEffect, useCallback, useMemo } from 'react';
import { DayPicker, DateRange } from 'react-day-picker';
import { format, startOfDay } from 'date-fns';
import { getAvailability, blockDates, unblockDates } from '@/services/availability';
import { BlockedRange } from '@/types';
import { toast } from 'react-hot-toast';
import { Loader2, Calendar as CalendarIcon, X, Plus, AlertCircle, RefreshCw } from 'lucide-react';
import { Button } from '@/components/ui/Button';

interface CalendarManagerProps {
  listingId: string;
}

export default function CalendarManager({ listingId }: CalendarManagerProps) {
  const [blockedRanges, setBlockedRanges] = useState<BlockedRange[]>([]);
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState<string | null>(null);
  const [errorCode, setErrorCode] = useState<string | null>(null);
  const [submitting, setSubmitting] = useState(false);
  const [selectedRange, setSelectedRange] = useState<DateRange | undefined>();

  const loadAvailability = useCallback(async () => {
    let isMounted = true;
    try {
      setLoading(true);
      setError(null);
      setErrorCode(null);
      const data = await getAvailability(listingId);
      if (isMounted) {
        setBlockedRanges(data.blockedRanges || []);
      }
    } catch (err: any) {
      if (isMounted) {
        console.error('[CalendarManager] Failed to load availability:', err);
        setErrorCode(err?.code || 'AVAILABILITY_LOAD_FAILED');
        setError(err?.message || 'Unable to load availability schedule. Retry available.');
      }
    } finally {
      if (isMounted) {
        setLoading(false);
      }
    }
  }, [listingId]);

  useEffect(() => {
    loadAvailability();
  }, [loadAvailability]);

  const handleBlockDates = async () => {
    if (!selectedRange?.from || !selectedRange?.to) {
      toast.error('Please select a valid date range');
      return;
    }

    setSubmitting(true);
    try {
      await blockDates(
        listingId,
        format(selectedRange.from, 'yyyy-MM-dd'),
        format(selectedRange.to, 'yyyy-MM-dd')
      );
      toast.success('Dates blocked successfully');
      setSelectedRange(undefined);
      await loadAvailability();
    } catch (err: any) {
      const message = err?.message || 'Unable to block selected dates. Retry available.';
      toast.error(message);
    } finally {
      setSubmitting(false);
    }
  };

  const handleUnblock = async (blockId: string) => {
    try {
      await unblockDates(listingId, blockId);
      toast.success('Dates unblocked successfully');
      await loadAvailability();
    } catch (err: any) {
      toast.error(err?.message || 'Unable to unblock dates. Retry available.');
    }
  };

  // Convert blocked ranges to disabled dates for the picker (memoized)
  const disabledDays = useMemo(() => {
    return blockedRanges.map(range => ({
      from: new Date(range.startDate),
      to: new Date(range.endDate)
    }));
  }, [blockedRanges]);

  const today = useMemo(() => startOfDay(new Date()), []);

  if (loading && blockedRanges.length === 0) {
    return (
      <div className="flex flex-col items-center justify-center p-8 bg-surface-lowest dark:bg-surface-subtle rounded-2xl border border-border-subtle gap-3 text-text-muted">
        <Loader2 className="w-6 h-6 animate-spin text-brand-primary" />
        <span className="text-xs font-semibold">Loading availability calendar...</span>
      </div>
    );
  }

  if (error && blockedRanges.length === 0) {
    return (
      <div className="p-6 bg-status-danger-bg rounded-2xl border border-status-error-border/20 text-center space-y-4">
        <AlertCircle className="w-8 h-8 text-status-danger-text mx-auto" />
        <div className="space-y-1">
          <p className="text-xs font-bold text-text-primary">
            {errorCode === 'SESSION_EXPIRED'
              ? 'Session Expired'
              : errorCode === 'PERMISSION_DENIED'
              ? 'Permission Denied'
              : errorCode === 'LISTING_NOT_FOUND'
              ? 'Listing Not Found'
              : 'Availability Synchronization Failed'}
          </p>
          <p className="text-xs text-text-secondary max-w-sm mx-auto">{error}</p>
        </div>
        <div className="flex items-center justify-center gap-3">
          {errorCode === 'SESSION_EXPIRED' ? (
            <Button asChild variant="primary" size="sm" className="gap-1.5 min-h-[44px]">
              <a href="/login?from=/owner">Sign In Again</a>
            </Button>
          ) : (
            <Button variant="outline" size="sm" onClick={loadAvailability} className="gap-1.5 min-h-[44px]">
              <RefreshCw className="w-4 h-4" /> Retry
            </Button>
          )}
        </div>
      </div>
    );
  }

  return (
    <div className="space-y-6">
      <div className="bg-surface-lowest dark:bg-surface-subtle rounded-2xl border border-border-subtle/50 dark:border-slate-800 shadow-sm p-6">
        <div className="flex items-center gap-2 mb-4">
          <CalendarIcon className="w-5 h-5 text-brand-primary" />
          <h3 className="font-bold text-text-primary text-base">Manage Availability</h3>
        </div>

        <div className="grid grid-cols-1 md:grid-cols-2 gap-8">
          <div className="flex flex-col items-center border border-border-subtle/60 rounded-2xl p-4 bg-surface-base/50 dark:bg-slate-900/40">
            <DayPicker
              mode="range"
              selected={selectedRange}
              onSelect={setSelectedRange}
              disabled={[{ before: today }, ...disabledDays]}
              footer={
                <div className="mt-4 pt-4 border-t border-border-subtle/40 w-full">
                  {selectedRange?.from && selectedRange?.to ? (
                    <div className="space-y-3">
                      <p className="text-xs font-medium text-text-secondary">
                        Selected: <span className="text-text-primary font-bold">{format(selectedRange.from, 'MMM d')} - {format(selectedRange.to, 'MMM d')}</span>
                      </p>
                      <button
                        type="button"
                        onClick={handleBlockDates}
                        disabled={submitting}
                        className="w-full min-h-[44px] py-2.5 bg-brand-primary hover:bg-brand-hover text-white text-xs font-bold rounded-xl transition-all flex items-center justify-center gap-2 shadow-sm focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-brand-500"
                        aria-label="Block selected dates"
                      >
                        {submitting ? <Loader2 className="w-4 h-4 animate-spin" /> : <Plus className="w-4 h-4" />}
                        Block Selected Dates
                      </button>
                    </div>
                  ) : (
                    <p className="text-xs text-text-muted italic">Select a range on the calendar to block dates.</p>
                  )}
                </div>
              }
              styles={{
                caption: { color: 'var(--text-primary)', fontWeight: '700' },
                head_cell: { color: 'var(--text-secondary)', fontSize: '0.75rem', fontWeight: '700', textTransform: 'uppercase' },
              }}
              modifiersStyles={{
                selected: { backgroundColor: 'var(--brand-primary)', color: '#ffffff' },
                today: { color: 'var(--brand-primary)', fontWeight: 'bold' }
              }}
            />
          </div>

          <div className="space-y-4">
            <h4 className="text-xs font-bold text-text-secondary uppercase tracking-wider">Currently Blocked</h4>
            {blockedRanges.length === 0 ? (
              <div className="text-center py-8 bg-surface-base/30 dark:bg-slate-900/20 rounded-xl border border-dashed border-border-subtle">
                <p className="text-xs text-text-muted">No dates are currently blocked.</p>
              </div>
            ) : (
              <div className="space-y-2 max-h-[300px] overflow-y-auto pr-2 custom-scrollbar">
                {blockedRanges.map((range, i) => (
                  <div key={range.id || i} className="flex items-center justify-between p-3 bg-surface-lowest dark:bg-surface-subtle border border-border-subtle/60 rounded-xl shadow-sm">
                    <div>
                      <p className="text-xs font-bold text-text-primary">
                        {format(new Date(range.startDate), 'MMM d')} - {format(new Date(range.endDate), 'MMM d, yyyy')}
                      </p>
                      <span className={`text-xs font-black uppercase tracking-widest ${range.reason === 'BOOKING' ? 'text-blue-600 dark:text-blue-400' : 'text-amber-600 dark:text-amber-400'}`}>
                        {range.reason}
                      </span>
                    </div>
                    {range.reason === 'MANUAL' && range.id && (
                      <button
                        type="button"
                        onClick={() => handleUnblock(range.id!)}
                        className="min-h-[44px] min-w-[44px] p-2 text-text-muted hover:text-status-danger-text hover:bg-status-danger-bg rounded-xl transition-colors flex items-center justify-center focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-status-error-border"
                        aria-label="Unblock dates"
                      >
                        <X className="w-4 h-4" />
                      </button>
                    )}
                  </div>
                ))}
              </div>
            )}
          </div>
        </div>
      </div>
    </div>
  );
}
