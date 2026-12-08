// src/app/(protected)/admin/kyc-review/page.tsx
'use client';

import { useState, useEffect, useCallback, useRef } from 'react';
import { useRouter } from 'next/navigation';
import { toast } from 'react-hot-toast';
import { 
  Building2, User, Phone, Mail, MapPin, 
  KeyRound, Loader2, CheckCircle2, ArrowLeft, 
  ShieldAlert, AlertCircle, Check, X, FileText
} from 'lucide-react';
import { useAuth } from '@/hooks/useAuth';
import { supabase } from '@/lib/supabase';
import { approveKYCAction, rejectKYCAction } from '@/app/actions/admin';
import { Button } from '@/components/ui/Button';
import { Card } from '@/components/ui/Card';
import { Typography } from '@/components/ui/Typography';
import { PageContainer } from '@/components/layout/PageContainer';
import { formatPanMasked, formatBankAccountMasked } from '@/lib/kyc/masking';

interface PendingApplication {
  user_id: string;
  kyc_status: string;
  pan_number: string | null;
  gst_number: string | null;
  gst_status: string | null;
  tax_collection: string | null;
  aadhaar_last4: string | null;
  created_at: string;
  full_name: string;
  email: string;
  account_number: string | null;
  bank_account_number_masked?: string | null;
  ifsc: string | null;
  upi_id: string | null;
}

export default function AdminKYCReviewPage() {
  const { user, isLoading: authLoading, isAdmin } = useAuth();
  const router = useRouter();

  const [applications, setApplications] = useState<PendingApplication[]>([]);
  const [loading, setLoading] = useState(true);
  const [processingId, setProcessingId] = useState<string | null>(null);

  // Reject Modal State
  const [showRejectModal, setShowRejectModal] = useState(false);
  const [rejectId, setRejectId] = useState<string | null>(null);
  const [rejectionReason, setRejectionReason] = useState('');
  const [rejecting, setRejecting] = useState(false);

  const fetchApplications = useCallback(async () => {
    setLoading(true);
    try {
      // 1. Fetch pending profiles
      const { data: profiles, error: profileErr } = await supabase
        .from('user_profiles')
        .select(`
          user_id,
          kyc_status,
          pan_number,
          gst_number,
          aadhaar_last4,
          created_at
        `)
        .in('kyc_status', ['PENDING_REVIEW', 'SUBMITTED']);

      if (profileErr) throw profileErr;

      if (!profiles || profiles.length === 0) {
        setApplications([]);
        return;
      }

      const userIds = profiles.map(p => p.user_id);

      // 2. Fetch user names and emails
      const { data: users, error: userErr } = await supabase
        .from('users')
        .select('id, full_name, email')
        .in('id', userIds);

      if (userErr) throw userErr;

      // 3. Fetch payout accounts and UPI payout methods
      const { data: payoutAccounts, error: payoutErr } = await supabase
        .from('owner_payout_accounts')
        .select('owner_id, account_number, bank_account_number_masked, ifsc')
        .in('owner_id', userIds);

      if (payoutErr) throw payoutErr;

      const { data: upiMethods } = await supabase
        .from('payout_methods')
        .select('user_id, upi_id')
        .in('user_id', userIds);

      const { data: taxProfiles } = await supabase
        .from('owner_tax_profiles')
        .select('user_id, gst_status, gstin, tax_collection')
        .in('user_id', userIds);

      // 4. Map together
      const mapped: PendingApplication[] = profiles.map(profile => {
        const u = users?.find(item => item.id === profile.user_id);
        const pa = payoutAccounts?.find(item => item.owner_id === profile.user_id);
        const upi = upiMethods?.find(item => item.user_id === profile.user_id);
        const tax = taxProfiles?.find(item => item.user_id === profile.user_id);

        return {
          user_id: profile.user_id,
          kyc_status: profile.kyc_status,
          pan_number: profile.pan_number,
          gst_number: tax?.gstin || profile.gst_number,
          gst_status: tax?.gst_status || (profile.gst_number ? 'registered' : null),
          tax_collection: tax?.tax_collection || null,
          aadhaar_last4: profile.aadhaar_last4,
          created_at: profile.created_at,
          full_name: u?.full_name || 'Unknown Owner',
          email: u?.email || 'N/A',
          account_number: pa?.account_number || null,
          bank_account_number_masked: pa?.bank_account_number_masked || null,
          ifsc: pa?.ifsc || null,
          upi_id: upi?.upi_id || null,
        };
      });

      setApplications(mapped);
    } catch (err: any) {
      console.error('Error fetching applications:', err);
      toast.error('Failed to load pending KYC reviews.');
    } finally {
      setLoading(false);
    }
  }, []);

  useEffect(() => {
    if (!authLoading && (!user || !isAdmin)) {
      router.push('/login?from=/admin/kyc-review');
    }
  }, [authLoading, user, isAdmin, router]);

  useEffect(() => {
    if (isAdmin) {
      fetchApplications();
    }
  }, [isAdmin, fetchApplications]);

  const fetchRef = useRef(fetchApplications);
  useEffect(() => { fetchRef.current = fetchApplications; }, [fetchApplications]);

  useEffect(() => {
    if (!isAdmin) return;

    const channel = supabase
      .channel('realtime:admin_kyc_review')
      .on(
        'postgres_changes',
        { event: '*', schema: 'public', table: 'user_profiles' },
        () => { fetchRef.current(); }
      )
      .on(
        'postgres_changes',
        { event: '*', schema: 'public', table: 'users' },
        () => { fetchRef.current(); }
      )
      .on(
        'postgres_changes',
        { event: '*', schema: 'public', table: 'owner_payout_accounts' },
        () => { fetchRef.current(); }
      )
      .subscribe();

    return () => {
      supabase.removeChannel(channel);
    };
  }, [isAdmin]);

  const handleApprove = async (userId: string) => {
    setProcessingId(userId);
    const toastId = toast.loading('Creating RazorpayX Contact & Fund Account...');
    try {
      const res = await approveKYCAction(userId);
      if (res.error) {
        toast.error(res.error, { id: toastId });
      } else {
        toast.success('KYC and Bank details approved successfully!', { id: toastId });
        await fetchApplications();
      }
    } catch (err: any) {
      toast.error(err.message || 'Approval failed.', { id: toastId });
    } finally {
      setProcessingId(null);
    }
  };

  const handleOpenReject = (userId: string) => {
    setRejectId(userId);
    setRejectionReason('');
    setShowRejectModal(true);
  };

  const handleRejectSubmit = async () => {
    if (!rejectId) return;
    if (!rejectionReason.trim()) return toast.error('Please enter a rejection reason.');

    setRejecting(true);
    const toastId = toast.loading('Rejecting KYC application...');
    try {
      const res = await rejectKYCAction(rejectId, rejectionReason);
      if (res.error) {
        toast.error(res.error, { id: toastId });
      } else {
        toast.success('KYC application rejected.', { id: toastId });
        setShowRejectModal(false);
        await fetchApplications();
      }
    } catch (err: any) {
      toast.error(err.message || 'Rejection failed.', { id: toastId });
    } finally {
      setRejecting(false);
    }
  };

  if (authLoading || !isAdmin) {
    return (
      <div className="flex flex-col items-center justify-center min-h-[400px] bg-[#0d0f12] text-white">
        <Loader2 className="w-8 h-8 animate-spin text-[#4f46e5] mb-2" />
        <p className="text-sm font-medium text-gray-400">Verifying administrator access...</p>
      </div>
    );
  }

  return (
    <PageContainer>
      <div className="max-w-7xl mx-auto space-y-6">
        
        {/* Header */}
        <div className="flex items-center gap-4 border-b border-gray-800 pb-6">
          <button
            onClick={() => router.push('/admin')}
            className="p-2 rounded-lg bg-gray-900 hover:bg-gray-800 border border-gray-850 transition"
          >
            <ArrowLeft className="h-5 w-5 text-gray-400" />
          </button>
          <div>
            <h1 className="text-2xl font-bold text-white">Owner KYC Verification Queue</h1>
            <p className="text-sm text-gray-400">Verify owner PAN details, Aadhaar status, and RazorpayX banking accounts.</p>
          </div>
        </div>

        {/* Table list */}
        {loading ? (
          <div className="flex flex-col items-center justify-center py-20 text-[#94a3b8]">
            <Loader2 className="w-8 h-8 animate-spin text-[#4f46e5] mb-3" />
            <p className="text-sm">Loading applications...</p>
          </div>
        ) : applications.length === 0 ? (
          <div className="text-center py-20 bg-gray-900/30 border border-dashed border-gray-850 rounded-2xl">
            <CheckCircle2 className="mx-auto h-12 w-12 text-emerald-500/50 mb-3" />
            <h3 className="text-base font-semibold text-white">Verification Queue Empty</h3>
            <p className="text-sm text-gray-500 mt-1">There are no pending owner KYC onboarding submissions currently.</p>
          </div>
        ) : (
          <div className="bg-gray-900/40 rounded-2xl border border-gray-850 overflow-hidden">
            <div className="overflow-x-auto">
              <table className="w-full text-sm text-left border-collapse">
                <thead className="bg-[#0f1115] text-xs font-semibold text-gray-400 border-b border-gray-850">
                  <tr>
                    <th className="px-6 py-4">Owner Name & Email</th>
                    <th className="px-6 py-4">PAN Details</th>
                    <th className="px-6 py-4">Aadhaar (Last 4)</th>
                    <th className="px-6 py-4">GST Declaration</th>
                    <th className="px-6 py-4">Payout Method</th>
                    <th className="px-6 py-4">Submitted At</th>
                    <th className="px-6 py-4 text-center">Actions</th>
                  </tr>
                </thead>
                <tbody className="divide-y divide-gray-850">
                  {applications.map((app) => (
                    <tr key={app.user_id} className="hover:bg-gray-900/10 transition">
                      <td className="px-6 py-4">
                        <div className="font-semibold text-white">{app.full_name}</div>
                        <div className="text-xs text-gray-500 flex items-center gap-1 mt-0.5">
                          <Mail className="h-3 w-3" />
                          {app.email}
                        </div>
                      </td>
                      <td className="px-6 py-4 font-mono text-xs text-gray-300 uppercase">
                        {formatPanMasked(app.pan_number)}
                      </td>
                      <td className="px-6 py-4 text-gray-300">
                        {app.aadhaar_last4 ? `•••• •••• ${app.aadhaar_last4}` : 'N/A'}
                      </td>
                      <td className="px-6 py-4 text-xs">
                        {app.gst_status === 'unregistered' ? (
                          <span className="inline-flex items-center px-2 py-0.5 rounded-full bg-slate-800 text-slate-300 font-medium text-[11px]">
                            Unregistered (Exempt)
                          </span>
                        ) : app.gst_number ? (
                          <div>
                            <div className="font-mono text-xs uppercase text-gray-200">{app.gst_number}</div>
                            {app.tax_collection && (
                              <div className="text-[10px] text-gray-500 capitalize">
                                {app.tax_collection.replace('_', ' ')}
                              </div>
                            )}
                          </div>
                        ) : (
                          <span className="text-gray-500 italic">Not provided</span>
                        )}
                      </td>
                      <td className="px-6 py-4">
                        {app.upi_id ? (
                          <div>
                            <span className="inline-flex items-center px-2 py-0.5 rounded-md bg-brand-primary/10 text-brand-primary font-mono text-xs font-semibold">
                              UPI: {app.upi_id}
                            </span>
                          </div>
                        ) : (app.bank_account_number_masked || app.account_number) ? (
                          <div>
                            <div className="font-semibold text-white font-mono text-xs">
                              A/C: {formatBankAccountMasked(app.bank_account_number_masked || app.account_number)}
                            </div>
                            <div className="text-xs text-gray-500 font-mono mt-0.5">IFSC: {app.ifsc}</div>
                          </div>
                        ) : (
                          <span className="text-red-500 text-xs italic">Missing payout details</span>
                        )}
                      </td>
                      <td className="px-6 py-4 text-xs text-gray-500">
                        {new Date(app.created_at).toLocaleString('en-IN')}
                      </td>
                      <td className="px-6 py-4 text-center">
                        <div className="flex items-center justify-center gap-2">
                          <Button
                            size="sm"
                            disabled={processingId !== null || (!app.account_number && !app.bank_account_number_masked && !app.upi_id)}
                            onClick={() => handleApprove(app.user_id)}
                            className="bg-emerald-650 hover:bg-emerald-600 disabled:bg-gray-800 text-white rounded-lg flex items-center gap-1.5"
                          >
                            {processingId === app.user_id ? (
                              <Loader2 className="h-3.5 w-3.5 animate-spin" />
                            ) : (
                              <Check className="h-3.5 w-3.5" />
                            )}
                            Approve
                          </Button>
                          <Button
                            size="sm"
                            disabled={processingId !== null}
                            onClick={() => handleOpenReject(app.user_id)}
                            className="bg-red-700 hover:bg-red-650 disabled:bg-gray-800 text-white rounded-lg flex items-center gap-1.5"
                          >
                            <X className="h-3.5 w-3.5" />
                            Reject
                          </Button>
                        </div>
                      </td>
                    </tr>
                  ))}
                </tbody>
              </table>
            </div>
          </div>
        )}

      </div>

      {/* Reject Reason Modal */}
      {showRejectModal && (
        <div className="fixed inset-0 z-50 flex items-center justify-center bg-black/60 backdrop-blur-sm p-4">
          <div className="w-full max-w-md rounded-2xl border border-gray-800 bg-[#0f1115] p-6 shadow-2xl space-y-4">
            <div className="flex items-center gap-3 text-red-500">
              <AlertCircle className="h-6 w-6" />
              <h2 className="text-lg font-bold text-white">Reject KYC Onboarding</h2>
            </div>
            
            <p className="text-xs text-gray-400">
              Enter a clear rejection reason. This reason will be emailed to the store owner and shown on their dashboard onboarding checklist.
            </p>

            <div>
              <label className="block text-xs font-semibold text-gray-400 mb-1.5 uppercase tracking-wide">Rejection Reason</label>
              <textarea
                required
                rows={4}
                value={rejectionReason}
                onChange={e => setRejectionReason(e.target.value)}
                placeholder="Specify the reason (e.g. Invalid IFSC Code or PAN name mismatch)"
                className="w-full px-4 py-2.5 bg-gray-950 border border-gray-850 rounded-lg text-white placeholder-gray-600 focus:outline-none focus:border-red-600 text-sm"
              />
            </div>

            <div className="flex items-center justify-end gap-2 pt-2">
              <Button
                variant="secondary"
                disabled={rejecting}
                onClick={() => setShowRejectModal(false)}
                className="rounded-lg text-gray-400 hover:text-white"
              >
                Cancel
              </Button>
              <Button
                disabled={rejecting}
                onClick={handleRejectSubmit}
                className="bg-red-750 hover:bg-red-700 text-white rounded-lg px-4 py-2 font-semibold"
              >
                {rejecting ? <Loader2 className="h-4 w-4 animate-spin" /> : 'Confirm Rejection'}
              </Button>
            </div>
          </div>
        </div>
      )}
    </PageContainer>
  );
}
