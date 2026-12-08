'use client';

import { useState, useEffect } from 'react';
import { supabase } from '@/lib/supabase';
import { Badge } from '@/components/ui/Badge';
import { Typography } from '@/components/ui/Typography';
import { Button } from '@/components/ui/Button';
import { Clock, ShieldCheck, ShieldAlert, Video, Calendar, AlertCircle } from 'lucide-react';
import Link from 'next/link';

interface KYCApplication {
  status: 'SUBMITTED' | 'VIDEO_CALL_SCHEDULED' | 'APPROVED' | 'REJECTED';
  video_call_scheduled_at?: string;
  video_call_link?: string;
  rejection_reason?: string;
}

export function KYCStatusBadge({ userId }: { userId?: string }) {
  const [kyc, setKyc] = useState<KYCApplication | null>(null);
  const [loading, setLoading] = useState(true);

  useEffect(() => {
    if (!userId) return;

    // Fetch initial status
    const fetchInitial = async () => {
      try {
        const { data, error } = await supabase
          .from('owner_kyc_applications')
          .select('status, video_call_scheduled_at, video_call_link, rejection_reason')
          .eq('user_id', userId)
          .maybeSingle();

        if (error) throw error;
        setKyc(data);
      } catch (err) {
        console.error('Error fetching KYC status:', err);
      } finally {
        setLoading(false);
      }
    };

    fetchInitial();

    // Subscribe to realtime updates
    const channel = supabase
      .channel(`kyc_status_${userId}`)
      .on(
        'postgres_changes',
        {
          event: '*',
          schema: 'public',
          table: 'owner_kyc_applications',
          filter: `user_id=eq.${userId}`
        },
        (payload: any) => {
          if (payload.new) {
            setKyc(payload.new as KYCApplication);
          }
        }
      )
      .subscribe();

    return () => {
      supabase.removeChannel(channel);
    };
  }, [userId]);

  if (loading) {
    return (
      <div className="flex items-center gap-2 text-xs text-text-secondary">
        <Clock className="w-3.5 h-3.5 animate-spin text-brand-primary" />
        <span>Syncing verification status...</span>
      </div>
    );
  }

  if (!kyc) {
    return (
      <div className="flex flex-col gap-2 items-start p-4 bg-amber-50 dark:bg-amber-950/10 border border-amber-200 dark:border-amber-900/30 rounded-2xl">
        <div className="flex items-center gap-2 text-amber-800 dark:text-amber-400">
          <AlertCircle className="w-4 h-4 shrink-0" />
          <span className="font-bold text-xs uppercase tracking-wider">Store KYC Required</span>
        </div>
        <p className="text-xs text-text-secondary leading-relaxed">
          You must verify your store details to publish items and accept rentals.
        </p>
        <Button asChild size="sm" variant="primary" className="rounded-full min-h-[44px] px-5 text-xs font-semibold mt-1">
          <Link href="/dashboard/kyc">Verify Store Now</Link>
        </Button>
      </div>
    );
  }

  // Submitted
  if (kyc.status === 'SUBMITTED') {
    return (
      <div className="flex flex-col gap-2 items-start p-4 bg-brand-50/10 dark:bg-brand-950/10 border border-brand-200/30 rounded-2xl">
        <div className="flex items-center gap-2">
          <Badge variant="warning" dot>Under Review</Badge>
        </div>
        <p className="text-xs text-text-secondary leading-relaxed">
          Store KYC is under review. Our safety team will contact you within 48 hours for verification.
        </p>
      </div>
    );
  }

  // Video Call Scheduled
  if (kyc.status === 'VIDEO_CALL_SCHEDULED') {
    const callDate = kyc.video_call_scheduled_at 
      ? new Date(kyc.video_call_scheduled_at).toLocaleString('en-IN', {
          day: 'numeric',
          month: 'short',
          hour: '2-digit',
          minute: '2-digit'
        })
      : 'Scheduled';

    return (
      <div className="flex flex-col gap-3 items-start p-4 bg-sky-50 dark:bg-sky-950/10 border border-sky-200 dark:border-sky-900/30 rounded-2xl w-full">
        <div className="flex items-center justify-between w-full">
          <Badge variant="info" dot>Video Call Scheduled</Badge>
          <Video className="w-4 h-4 text-sky-600 dark:text-sky-400" />
        </div>
        
        <div className="space-y-1 text-xs font-sans">
          <div className="flex items-center gap-2 text-text-primary font-bold">
            <Calendar className="w-3.5 h-3.5 text-sky-600" />
            <span>Time: {callDate}</span>
          </div>
          <p className="text-text-secondary leading-relaxed">
            Ensure you are present inside the store with products visible during the verification call.
          </p>
        </div>

        {kyc.video_call_link && (
          <Button asChild size="sm" variant="success" className="w-full rounded-full min-h-[44px] gap-1.5 text-xs font-bold text-white shadow-sm mt-1">
            <a href={kyc.video_call_link} target="_blank" rel="noopener noreferrer">
              <Video className="w-3.5 h-3.5" /> Join Call Room
            </a>
          </Button>
        )}
      </div>
    );
  }

  // Approved
  if (kyc.status === 'APPROVED') {
    return (
      <div className="flex items-center gap-2 p-3 bg-emerald-50 dark:bg-emerald-950/10 border border-emerald-200 dark:border-emerald-900/30 rounded-2xl text-emerald-800 dark:text-emerald-400">
        <ShieldCheck className="w-5 h-5 shrink-0" />
        <span className="font-bold text-xs uppercase tracking-wider">Store Verified</span>
      </div>
    );
  }

  // Rejected
  if (kyc.status === 'REJECTED') {
    return (
      <div className="flex flex-col gap-2 items-start p-4 bg-red-50 dark:bg-red-950/10 border border-red-200 dark:border-red-900/30 rounded-2xl">
        <div className="flex items-center gap-2 text-red-800 dark:text-red-400">
          <ShieldAlert className="w-4 h-4 shrink-0" />
          <span className="font-bold text-xs uppercase tracking-wider">KYC Rejected</span>
        </div>
        <p className="text-xs text-text-secondary leading-relaxed">
          Reason: <span className="text-text-primary font-semibold font-sans">{kyc.rejection_reason || 'Verification criteria not met.'}</span>
        </p>
        <Button asChild size="sm" variant="outline" className="rounded-full min-h-[44px] px-5 text-xs font-semibold mt-1 border-red-200 text-red-600 hover:bg-red-50">
          <Link href="/dashboard/kyc">Reapply Store KYC</Link>
        </Button>
      </div>
    );
  }

  return null;
}
