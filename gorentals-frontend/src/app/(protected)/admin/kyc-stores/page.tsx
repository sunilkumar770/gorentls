'use client';

import { useState, useEffect, useCallback } from 'react';
import { useRouter, usePathname } from 'next/navigation';
import { toast } from 'react-hot-toast';
import { 
  Building2, User, Phone, Mail, MapPin, 
  KeyRound, Calendar, Video, 
  Clipboard, ChevronLeft, ChevronRight, Check, 
  X, Search, ExternalLink, ShieldAlert, 
  Loader2, CheckCircle2
} from 'lucide-react';
import { useAuth } from '@/hooks/useAuth';
import { supabase } from '@/lib/supabase';
import { Button } from '@/components/ui/Button';
import { Card } from '@/components/ui/Card';
import { Typography } from '@/components/ui/Typography';
import { sanitizePostgrestFilter } from '@/lib/sanitize';

interface StoreKYCApplication {
  id: string;
  user_id: string;
  store_name: string;
  store_phone: string;
  store_email: string;
  store_type: string;
  store_address_line1: string;
  store_address_line2: string | null;
  store_city: string;
  store_state: string;
  store_pincode: string;
  products_description: string;
  products_quantity_summary: string;
  passkey: string;
  aadhaar_front_url: string | null;
  aadhaar_back_url: string | null;
  store_bill_url: string | null;
  store_photo_url: string | null;
  google_business_url?: string | null;
  google_rating?: number | null;
  google_review_count?: number | null;
  status: 'SUBMITTED' | 'VIDEO_CALL_SCHEDULED' | 'APPROVED' | 'REJECTED';
  video_call_scheduled_at: string | null;
  video_call_link: string | null;
  reviewed_by: string | null;
  reviewed_at: string | null;
  rejection_reason: string | null;
  admin_notes: string | null;
  created_at: string;
  updated_at: string;
  owner?: {
    full_name: string;
    email: string;
  };
}

const PAGE_SIZE = 50;

export default function AdminKYCStoresPage() {
  const { user, isLoading: authLoading, isAdmin } = useAuth();
  const router = useRouter();
  const pathname = usePathname();

  // State
  const [applications, setApplications] = useState<StoreKYCApplication[]>([]);
  const [loading, setLoading] = useState(true);
  const [totalCount, setTotalCount] = useState(0);
  const [page, setPage] = useState(0);
  const [search, setSearch] = useState('');
  const [statusFilter, setStatusFilter] = useState<string>('ALL');

  // Detail panel and actions
  const [selectedApp, setSelectedApp] = useState<StoreKYCApplication | null>(null);
  const [signedUrls, setSignedUrls] = useState<Record<string, string>>({});
  const [loadingUrls, setLoadingUrls] = useState(false);
  const [notes, setNotes] = useState('');
  const [googleUrl, setGoogleUrl] = useState('');
  const [googleRatingInput, setGoogleRatingInput] = useState('');
  const [googleReviewCountInput, setGoogleReviewCountInput] = useState('');
  const [savingNotes, setSavingNotes] = useState(false);

  // Scheduling call state
  const [showScheduleModal, setShowScheduleModal] = useState(false);
  const [callTime, setCallTime] = useState('');
  const [callLink, setCallLink] = useState('');
  const [scheduling, setScheduling] = useState(false);

  // Rejection modal state
  const [showRejectModal, setShowRejectModal] = useState(false);
  const [rejectionReason, setRejectionReason] = useState('');
  const [rejecting, setRejecting] = useState(false);

  const [processingAppId, setProcessingAppId] = useState<string | null>(null);

  // Route protection / Redirect to unified Control Center if accessed directly
  useEffect(() => {
    if (pathname === '/admin/kyc-stores') {
      router.replace('/admin?tab=kyc-stores');
    }
  }, [pathname, router]);

  // Fetch applications with pagination
  const fetchApplications = useCallback(async () => {
    setLoading(true);
    try {
      let query = supabase
        .from('owner_kyc_applications')
        .select('*, owner:users!user_id(full_name, email)', { count: 'exact' });

      // Apply Filters
      if (statusFilter !== 'ALL') {
        query = query.eq('status', statusFilter);
      }

      const sanitizedSearch = sanitizePostgrestFilter(search);
      if (sanitizedSearch !== '') {
        query = query.or(
          `store_name.ilike.%${sanitizedSearch}%,store_email.ilike.%${sanitizedSearch}%,store_city.ilike.%${sanitizedSearch}%,store_state.ilike.%${sanitizedSearch}%`
        );
      }

      // Range & Sort (created_at ASC -> oldest on top, newest at bottom)
      const { data, count, error } = await query
        .range(page * PAGE_SIZE, page * PAGE_SIZE + PAGE_SIZE - 1)
        .order('created_at', { ascending: true });

      if (error) throw error;

      setApplications((data as unknown as StoreKYCApplication[]) || []);
      setTotalCount(count || 0);
    } catch (err) {
      console.error('Error fetching stores:', err);
      toast.error('Failed to load Store KYC applications');
    } finally {
      setLoading(false);
    }
  }, [page, statusFilter, search]);

  useEffect(() => {
    if (isAdmin) {
      fetchApplications();
    }
  }, [isAdmin, fetchApplications]);

  useEffect(() => {
    if (!isAdmin) return;
    // Set up realtime listener for owner_kyc_applications
    const channel = supabase
      .channel('realtime:store_kyc')
      .on(
        'postgres_changes',
        { event: '*', schema: 'public', table: 'owner_kyc_applications' },
        () => {
          fetchApplications();
        }
      )
      .subscribe();

    return () => {
      supabase.removeChannel(channel);
    };
  }, [isAdmin, fetchApplications]);

  // Fetch signed URLs when an application is selected
  useEffect(() => {
    if (!selectedApp) {
      setSignedUrls({});
      return;
    }

    const fetchUrls = async () => {
      setLoadingUrls(true);
      const urls: Record<string, string> = {};
      const fields = [
        { key: 'aadhaar_front_url', label: 'aadhaar_front' },
        { key: 'aadhaar_back_url', label: 'aadhaar_back' },
        { key: 'store_bill_url', label: 'store_bill' },
        { key: 'store_photo_url', label: 'store_photo' }
      ];

      try {
        for (const field of fields) {
          const path = selectedApp[field.key as keyof StoreKYCApplication] as string | null;
          if (path) {
            const { data, error } = await supabase.storage
              .from('kyc-documents')
              .createSignedUrl(path, 3600); // 1 hour expiry
            
            if (error) {
              console.error(`Error signing URL for ${field.label}:`, error);
            } else if (data?.signedUrl) {
              urls[field.key] = data.signedUrl;
            }
          }
        }
        setSignedUrls(urls);
      } catch (err) {
        console.error('Failed to sign document URLs:', err);
      } finally {
        setLoadingUrls(false);
      }
    };

    fetchUrls();
  }, [selectedApp]);

  useEffect(() => {
    if (selectedApp) {
      setNotes(selectedApp.admin_notes || '');
      setGoogleUrl(selectedApp.google_business_url || '');
      setGoogleRatingInput(selectedApp.google_rating ? String(selectedApp.google_rating) : '');
      setGoogleReviewCountInput(selectedApp.google_review_count ? String(selectedApp.google_review_count) : '');
    }
  }, [selectedApp]);

  // Export current page rows to CSV
  const handleCopyPage = () => {
    if (applications.length === 0) {
      toast.error('No rows to copy');
      return;
    }

    const headers = ['store_name', 'owner_name', 'store_phone', 'store_email', 'city', 'state', 'status', 'created_at'];
    const csvRows = [headers.join(',')];

    for (const app of applications) {
      const ownerName = app.owner?.full_name || 'Unknown Owner';
      const cleanStoreName = app.store_name.replace(/"/g, '""');
      const cleanCity = app.store_city.replace(/"/g, '""');
      const cleanState = app.store_state.replace(/"/g, '""');

      const row = [
        `"${cleanStoreName}"`,
        `"${ownerName}"`,
        `"${app.store_phone}"`,
        `"${app.store_email}"`,
        `"${cleanCity}"`,
        `"${cleanState}"`,
        `"${app.status}"`,
        `"${app.created_at}"`
      ];
      csvRows.push(row.join(','));
    }

    const csvContent = csvRows.join('\n');

    if (navigator.clipboard && navigator.clipboard.writeText) {
      navigator.clipboard.writeText(csvContent)
        .then(() => toast.success(`Current page copied to clipboard (${applications.length} stores)`))
        .catch(() => toast.error('Failed to copy to clipboard'));
    } else {
      // Fallback for older browsers
      const textarea = document.createElement('textarea');
      textarea.value = csvContent;
      textarea.style.position = 'fixed';
      document.body.appendChild(textarea);
      textarea.select();
      try {
        document.execCommand('copy');
        toast.success(`Current page copied to clipboard (${applications.length} stores)`);
      } catch {
        toast.error('Failed to copy to clipboard');
      }
      document.body.removeChild(textarea);
    }
  };

  // Actions
  const handleSaveNotes = async () => {
    if (!selectedApp) return;
    setSavingNotes(true);
    try {
      const gRating = googleRatingInput ? parseFloat(googleRatingInput) : null;
      const gCount = googleReviewCountInput ? parseInt(googleReviewCountInput, 10) : 0;

      const { error } = await supabase
        .from('owner_kyc_applications')
        .update({ 
          admin_notes: notes,
          google_business_url: googleUrl || null,
          google_rating: gRating,
          google_review_count: gCount,
          updated_at: new Date().toISOString() 
        })
        .eq('id', selectedApp.id);

      if (error) throw error;
      toast.success('Admin notes & Google verification signal updated');
      
      // Update local state
      const updatedFields = {
        admin_notes: notes,
        google_business_url: googleUrl || null,
        google_rating: gRating,
        google_review_count: gCount,
      };
      setApplications(prev => prev.map(a => a.id === selectedApp.id ? { ...a, ...updatedFields } : a));
      setSelectedApp(prev => prev ? { ...prev, ...updatedFields } : null);
    } catch (err) {
      console.error(err);
      toast.error('Failed to update notes');
    } finally {
      setSavingNotes(false);
    }
  };

  const handleScheduleCall = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!selectedApp || !callTime || !callLink) {
      toast.error('Please specify both Call Scheduled Time and Video Call Link');
      return;
    }

    setScheduling(true);
    try {
      const { error } = await supabase
        .from('owner_kyc_applications')
        .update({
          status: 'VIDEO_CALL_SCHEDULED',
          video_call_scheduled_at: new Date(callTime).toISOString(),
          video_call_link: callLink,
          updated_at: new Date().toISOString()
        })
        .eq('id', selectedApp.id);

      if (error) throw error;
      toast.success('Video call scheduled and owner notified');
      setShowScheduleModal(false);
      
      // Refresh details
      const updated = { 
        ...selectedApp, 
        status: 'VIDEO_CALL_SCHEDULED' as const, 
        video_call_scheduled_at: new Date(callTime).toISOString(), 
        video_call_link: callLink 
      };
      setApplications(prev => prev.map(a => a.id === selectedApp.id ? updated : a));
      setSelectedApp(updated);
      
      // Reset call fields
      setCallTime('');
      setCallLink('');
    } catch (err) {
      console.error(err);
      toast.error('Failed to schedule video call');
    } finally {
      setScheduling(false);
    }
  };

  const handleApproveKYC = async (app: StoreKYCApplication) => {
    setProcessingAppId(app.id);
    const toastId = toast.loading('Verifying store and owner profile...');

    try {
      const { error } = await supabase
        .from('owner_kyc_applications')
        .update({
          status: 'APPROVED',
          reviewed_by: user?.id || null,
          reviewed_at: new Date().toISOString(),
          updated_at: new Date().toISOString()
        })
        .eq('id', app.id);

      if (error) throw error;
      
      toast.success('Store KYC approved and verified successfully!', { id: toastId });
      
      // Refresh local state
      const updated: StoreKYCApplication = { 
        ...app, 
        status: 'APPROVED', 
        reviewed_by: user?.id || null, 
        reviewed_at: new Date().toISOString() 
      };
      setApplications(prev => prev.map(a => a.id === app.id ? updated : a));
      if (selectedApp?.id === app.id) {
        setSelectedApp(updated);
      }
    } catch (err) {
      console.error(err);
      toast.error('Verification failed. Try again.', { id: toastId });
    } finally {
      setProcessingAppId(null);
    }
  };

  const handleRejectKYC = async () => {
    if (!selectedApp || !rejectionReason.trim()) {
      toast.error('Please specify a rejection reason');
      return;
    }

    setRejecting(true);
    try {
      const { error } = await supabase
        .from('owner_kyc_applications')
        .update({
          status: 'REJECTED',
          rejection_reason: rejectionReason,
          reviewed_by: user?.id || null,
          reviewed_at: new Date().toISOString(),
          updated_at: new Date().toISOString()
        })
        .eq('id', selectedApp.id);

      if (error) throw error;
      toast.success('Store KYC rejected. Owner notified.');
      setShowRejectModal(false);

      const updated: StoreKYCApplication = { 
        ...selectedApp, 
        status: 'REJECTED', 
        rejection_reason: rejectionReason, 
        reviewed_by: user?.id || null, 
        reviewed_at: new Date().toISOString() 
      };
      setApplications(prev => prev.map(a => a.id === selectedApp.id ? updated : a));
      setSelectedApp(updated);
      setRejectionReason('');
    } catch (err) {
      console.error(err);
      toast.error('Rejection failed');
    } finally {
      setRejecting(false);
    }
  };

  const totalPages = Math.ceil(totalCount / PAGE_SIZE);

  if (authLoading || !isAdmin) {
    return (
      <div className="flex flex-col items-center justify-center min-h-[500px] gap-4 text-muted-foreground">
        <Loader2 className="w-8 h-8 animate-spin text-primary" />
        <p className="text-sm font-medium">Checking authorization...</p>
      </div>
    );
  }

  return (
    <div className="space-y-6 animate-in fade-in duration-normal">
      
      {/* Sub-Header / Filters */}
      <div className="flex flex-col sm:flex-row sm:items-center justify-between border-b border-border pb-2 gap-4">
        <div>
          <h2 className="text-xl font-display font-bold text-text-primary">Store KYC Submissions</h2>
          <p className="text-xs text-text-secondary mt-1">
            Verify business owner details, schedule video calls, and approve verified stores.
          </p>
        </div>
        <div className="flex gap-2 items-center">
          <Button variant="secondary" size="sm" onClick={handleCopyPage} className="rounded-full shadow-sm">
            <Clipboard className="w-4 h-4 mr-1.5" /> Copy page ({applications.length})
          </Button>
        </div>
      </div>

        {/* Filters and Search Bar */}
        <div className="flex flex-col md:flex-row gap-4 items-center justify-between">
          <div className="relative w-full max-w-md">
            <Search className="absolute left-3.5 top-1/2 -translate-y-1/2 w-4 h-4 text-text-faint" />
            <input 
              type="text"
              value={search}
              onChange={e => { setSearch(e.target.value); setPage(0); }}
              placeholder="Search by store name, email, city, state..."
              className="w-full pl-10 pr-4 py-2 bg-surface-lowest border border-border rounded-xl focus:ring-2 focus:ring-brand-primary/20 focus:border-brand-primary outline-none transition text-sm text-text-primary"
            />
            {search && (
              <button onClick={() => setSearch('')} className="absolute right-3.5 top-1/2 -translate-y-1/2 text-text-faint hover:text-text-primary">
                <X className="w-4 h-4" />
              </button>
            )}
          </div>
          
          <div className="flex items-center gap-2 w-full md:w-auto overflow-x-auto pb-1 md:pb-0">
            {['ALL', 'SUBMITTED', 'VIDEO_CALL_SCHEDULED', 'APPROVED', 'REJECTED'].map((filterVal) => {
              const active = statusFilter === filterVal;
              return (
                <button
                  key={filterVal}
                  onClick={() => { setStatusFilter(filterVal); setPage(0); }}
                  className={`px-4 py-1.5 rounded-full text-xs font-bold whitespace-nowrap transition ${
                    active 
                      ? 'bg-brand-primary text-white shadow-sm' 
                      : 'bg-surface-lowest border border-border hover:border-border-strong text-text-secondary'
                  }`}
                >
                  {filterVal.replace(/_/g, ' ')}
                </button>
              );
            })}
          </div>
        </div>

        {/* Table & Side Panel Grid */}
        <div className="grid grid-cols-1 lg:grid-cols-12 gap-8 items-start">
          
          {/* Applications Table */}
          <div className="lg:col-span-8 space-y-4">
            <div className="bg-card rounded-3xl border border-border overflow-hidden shadow-sm">
              <div className="overflow-x-auto">
                <table className="w-full text-sm text-left border-collapse">
                  <thead className="bg-surface-lowest text-text-secondary uppercase tracking-wider text-[10px] font-bold border-b border-border">
                    <tr>
                      <th className="px-6 py-4">Store Name</th>
                      <th className="px-6 py-4">Owner Name</th>
                      <th className="px-6 py-4">Contact</th>
                      <th className="px-6 py-4">City & State</th>
                      <th className="px-6 py-4">Status</th>
                      <th className="px-6 py-4 text-center">Actions</th>
                    </tr>
                  </thead>
                  <tbody className="divide-y divide-border">
                    {loading ? (
                      <tr>
                        <td colSpan={6} className="px-6 py-20 text-center text-text-secondary">
                          <Loader2 className="w-8 h-8 animate-spin mx-auto text-brand-primary mb-3" />
                          <span className="font-semibold text-xs">Loading KYC applications...</span>
                        </td>
                      </tr>
                    ) : applications.length === 0 ? (
                      <tr>
                        <td colSpan={6} className="px-6 py-20 text-center">
                          <Building2 className="w-12 h-12 text-text-faint mx-auto mb-3" />
                          <h3 className="text-sm font-bold text-text-primary">No Applications Found</h3>
                          <p className="text-xs text-text-secondary mt-1">There are no Store KYC applications matching your filters.</p>
                        </td>
                      </tr>
                    ) : (
                      applications.map((app) => {
                        const isSelected = selectedApp?.id === app.id;
                        return (
                          <tr 
                            key={app.id} 
                            onClick={() => setSelectedApp(app)}
                            className={`hover:bg-brand-50/[0.02] cursor-pointer transition ${
                              isSelected ? 'bg-brand-50/5 border-l-4 border-l-brand-primary' : ''
                            }`}
                          >
                            <td className="px-6 py-4 font-bold text-text-primary">
                              {app.store_name}
                              <span className="block text-[10px] font-bold text-text-faint uppercase mt-0.5">{app.store_type.replace(/_/g, ' ')}</span>
                            </td>
                            <td className="px-6 py-4 font-medium text-text-primary">
                              {app.owner?.full_name || 'Unknown'}
                            </td>
                            <td className="px-6 py-4 text-xs font-sans text-text-secondary space-y-0.5">
                              <div className="flex items-center gap-1.5"><Phone className="w-3 h-3 shrink-0" /> {app.store_phone}</div>
                              <div className="flex items-center gap-1.5"><Mail className="w-3 h-3 shrink-0" /> {app.store_email}</div>
                            </td>
                            <td className="px-6 py-4 text-text-secondary">
                              {app.store_city}, {app.store_state}
                            </td>
                            <td className="px-6 py-4">
                              <span className={`inline-flex items-center px-2.5 py-0.5 rounded-full text-[10px] font-bold uppercase tracking-wider ${
                                app.status === 'APPROVED' ? 'bg-emerald-100 dark:bg-emerald-950/20 text-emerald-700 dark:text-emerald-400' :
                                app.status === 'REJECTED' ? 'bg-red-100 dark:bg-red-950/20 text-red-700 dark:text-red-400' :
                                app.status === 'VIDEO_CALL_SCHEDULED' ? 'bg-sky-100 dark:bg-sky-950/20 text-sky-700 dark:text-sky-400' :
                                'bg-amber-100 dark:bg-amber-950/20 text-amber-700 dark:text-amber-400'
                              }`}>
                                {app.status.replace(/_/g, ' ')}
                              </span>
                            </td>
                            <td className="px-6 py-4 text-center" onClick={(e) => e.stopPropagation()}>
                              <div className="flex items-center justify-center gap-2">
                                {app.status !== 'APPROVED' ? (
                                  <Button 
                                    variant="success" 
                                    size="sm" 
                                    className="h-8 px-3 rounded-full text-[10px]"
                                    onClick={() => handleApproveKYC(app)}
                                    loading={processingAppId === app.id}
                                  >
                                    <Check className="w-3.5 h-3.5 mr-1" /> Verify
                                  </Button>
                                ) : (
                                  <CheckCircle2 className="w-5 h-5 text-emerald-600" />
                                )}
                              </div>
                            </td>
                          </tr>
                        );
                      })
                    )}
                  </tbody>
                </table>
              </div>
            </div>

            {/* Pagination Controls */}
            {totalPages > 1 && (
              <div className="flex items-center justify-between border-t border-border pt-4 px-2">
                <Typography variant="body-sm" className="text-text-secondary">
                  Showing <span className="font-bold text-text-primary">{page * PAGE_SIZE + 1}</span> to{' '}
                  <span className="font-bold text-text-primary">
                    {Math.min((page + 1) * PAGE_SIZE, totalCount)}
                  </span>{' '}
                  of <span className="font-bold text-text-primary">{totalCount}</span> stores
                </Typography>
                <div className="flex gap-2">
                  <Button
                    variant="outline"
                    size="sm"
                    onClick={() => setPage(p => Math.max(0, p - 1))}
                    disabled={page === 0}
                    className="rounded-full"
                  >
                    <ChevronLeft className="w-4 h-4 mr-1" /> Previous
                  </Button>
                  <Button
                    variant="outline"
                    size="sm"
                    onClick={() => setPage(p => Math.min(totalPages - 1, p + 1))}
                    disabled={page >= totalPages - 1}
                    className="rounded-full"
                  >
                    Next <ChevronRight className="w-4 h-4 ml-1" />
                  </Button>
                </div>
              </div>
            )}
          </div>

          {/* Details Drawer Slide-over panel */}
          <div className="lg:col-span-4 sticky top-6">
            {selectedApp ? (
              <Card className="p-6 space-y-6 shadow-md border border-border rounded-3xl animate-in fade-in slide-in-from-right-4 duration-300">
                <div className="flex items-start justify-between border-b border-border pb-4">
                  <div className="flex gap-3 items-center">
                    <div className="w-10 h-10 bg-brand-50 dark:bg-brand-950/20 text-brand-primary rounded-xl flex items-center justify-center font-bold text-lg border border-brand-200/10">
                      🏬
                    </div>
                    <div>
                      <h3 className="text-md font-bold text-text-primary leading-tight">{selectedApp.store_name}</h3>
                      <p className="text-xs text-text-secondary mt-0.5">Submitted by {selectedApp.owner?.full_name || 'Unknown'}</p>
                    </div>
                  </div>
                  <button onClick={() => setSelectedApp(null)} className="p-1 rounded-full hover:bg-surface-subtle text-text-faint hover:text-text-primary transition">
                    <X className="w-5 h-5" />
                  </button>
                </div>

                <div className="space-y-4 max-h-[600px] overflow-y-auto pr-1">
                  
                  {/* Address info */}
                  <div className="space-y-1 bg-surface-lowest p-4 border border-border rounded-2xl">
                    <div className="flex items-center gap-1.5 text-xs font-bold text-text-secondary uppercase tracking-wider">
                      <MapPin className="w-3.5 h-3.5 text-brand-primary" /> Store Address
                    </div>
                    <div className="text-xs text-text-primary pt-1 space-y-0.5 leading-relaxed font-sans font-medium">
                      <p>{selectedApp.store_address_line1}</p>
                      {selectedApp.store_address_line2 && <p>{selectedApp.store_address_line2}</p>}
                      <p>{selectedApp.store_city}, {selectedApp.store_state} - {selectedApp.store_pincode}</p>
                    </div>
                  </div>

                  {/* Contact details */}
                  <div className="space-y-2">
                    <Typography variant="label" className="text-text-secondary uppercase tracking-wider text-[10px] font-bold">Contact Details</Typography>
                    <div className="text-xs text-text-primary font-sans font-semibold space-y-1.5">
                      <div className="flex items-center gap-2"><Phone className="w-3.5 h-3.5 text-brand-primary shrink-0" /> {selectedApp.store_phone}</div>
                      <div className="flex items-center gap-2"><Mail className="w-3.5 h-3.5 text-brand-primary shrink-0" /> {selectedApp.store_email}</div>
                    </div>
                  </div>

                  {/* Products Details */}
                  <div className="space-y-2">
                    <Typography variant="label" className="text-text-secondary uppercase tracking-wider text-[10px] font-bold">Products & Quantity</Typography>
                    <div className="bg-surface-lowest p-3 border border-border rounded-2xl text-xs space-y-2">
                      <div>
                        <span className="font-bold text-text-primary block">Description:</span>
                        <p className="text-text-secondary leading-relaxed font-sans mt-0.5">{selectedApp.products_description}</p>
                      </div>
                      <div className="border-t border-border/60 pt-2 flex items-center justify-between">
                        <span className="font-bold text-text-primary">Summary:</span>
                        <span className="px-2 py-0.5 bg-brand-50 text-brand-primary rounded-full text-[10px] font-bold">{selectedApp.products_quantity_summary}</span>
                      </div>
                    </div>
                  </div>

                  {/* Passkey */}
                  <div className="bg-brand-50/5 border border-brand-200/20 p-3.5 rounded-2xl flex items-center justify-between">
                    <div className="flex items-center gap-2 text-xs font-bold text-text-primary">
                      <KeyRound className="w-4 h-4 text-brand-primary shrink-0" /> Verification Passkey:
                    </div>
                    <span className="font-mono text-sm font-black tracking-widest text-brand-primary px-3 py-1 bg-surface-lowest border border-border rounded-xl">
                      {selectedApp.passkey}
                    </span>
                  </div>

                  {/* Video Call Scheduled Info */}
                  {selectedApp.status === 'VIDEO_CALL_SCHEDULED' && (
                    <div className="bg-sky-50 dark:bg-sky-950/15 border border-sky-200/50 p-4 rounded-2xl space-y-2">
                      <div className="flex items-center justify-between">
                        <span className="text-xs font-bold text-sky-800 dark:text-sky-400 flex items-center gap-1.5">
                          <Calendar className="w-4 h-4" /> Video Call Scheduled
                        </span>
                      </div>
                      <p className="text-[11px] font-sans text-text-secondary leading-relaxed">
                        Time: <span className="font-bold text-text-primary">{selectedApp.video_call_scheduled_at ? new Date(selectedApp.video_call_scheduled_at).toLocaleString() : '—'}</span>
                      </p>
                      {selectedApp.video_call_link && (
                        <a 
                          href={selectedApp.video_call_link} 
                          target="_blank" 
                          rel="noopener noreferrer"
                          className="flex items-center justify-center gap-1.5 w-full bg-sky-600 text-white rounded-full py-1.5 text-xs font-bold hover:bg-sky-700 transition"
                        >
                          <Video className="w-3.5 h-3.5" /> Join Room
                        </a>
                      )}
                    </div>
                  )}

                  {/* Document Previews */}
                  <div className="space-y-3">
                    <Typography variant="label" className="text-text-secondary uppercase tracking-wider text-[10px] font-bold">Document Previews</Typography>
                    
                    {loadingUrls ? (
                      <div className="py-6 text-center text-text-secondary flex flex-col items-center justify-center gap-2">
                        <Loader2 className="w-5 h-5 animate-spin text-brand-primary" />
                        <span className="text-xs font-semibold">Generating signed preview URLs...</span>
                      </div>
                    ) : Object.keys(signedUrls).length === 0 ? (
                      <div className="text-center py-4 border border-dashed border-border rounded-2xl text-xs text-text-faint">
                        No files provided or loading failed
                      </div>
                    ) : (
                      <div className="grid grid-cols-2 gap-4">
                        {/* Aadhaar Front */}
                        {signedUrls.aadhaar_front_url && (
                          <div className="group relative border border-border bg-surface-lowest rounded-2xl overflow-hidden aspect-[4/3] flex flex-col justify-between">
                            <img src={signedUrls.aadhaar_front_url} alt="Aadhaar Front" className="object-cover w-full h-full" />
                            <div className="absolute inset-0 bg-black/60 opacity-0 group-hover:opacity-100 transition flex items-center justify-center gap-3">
                              <a href={signedUrls.aadhaar_front_url} target="_blank" rel="noopener noreferrer" className="p-2 bg-white rounded-full hover:scale-105 transition shadow-sm">
                                <ExternalLink className="w-4 h-4 text-text-primary" />
                              </a>
                            </div>
                            <span className="absolute bottom-2 left-2 text-[9px] font-bold bg-black/75 text-white px-2 py-0.5 rounded-full uppercase tracking-wider">Aadhaar Front</span>
                          </div>
                        )}

                        {/* Aadhaar Back */}
                        {signedUrls.aadhaar_back_url && (
                          <div className="group relative border border-border bg-surface-lowest rounded-2xl overflow-hidden aspect-[4/3] flex flex-col justify-between">
                            <img src={signedUrls.aadhaar_back_url} alt="Aadhaar Back" className="object-cover w-full h-full" />
                            <div className="absolute inset-0 bg-black/60 opacity-0 group-hover:opacity-100 transition flex items-center justify-center gap-3">
                              <a href={signedUrls.aadhaar_back_url} target="_blank" rel="noopener noreferrer" className="p-2 bg-white rounded-full hover:scale-105 transition shadow-sm">
                                <ExternalLink className="w-4 h-4 text-text-primary" />
                              </a>
                            </div>
                            <span className="absolute bottom-2 left-2 text-[9px] font-bold bg-black/75 text-white px-2 py-0.5 rounded-full uppercase tracking-wider">Aadhaar Back</span>
                          </div>
                        )}

                        {/* Store Bill */}
                        {signedUrls.store_bill_url && (
                          <div className="group relative border border-border bg-surface-lowest rounded-2xl overflow-hidden aspect-[4/3] flex flex-col justify-between">
                            <img src={signedUrls.store_bill_url} alt="Store Bill" className="object-cover w-full h-full" />
                            <div className="absolute inset-0 bg-black/60 opacity-0 group-hover:opacity-100 transition flex items-center justify-center gap-3">
                              <a href={signedUrls.store_bill_url} target="_blank" rel="noopener noreferrer" className="p-2 bg-white rounded-full hover:scale-105 transition shadow-sm">
                                <ExternalLink className="w-4 h-4 text-text-primary" />
                              </a>
                            </div>
                            <span className="absolute bottom-2 left-2 text-[9px] font-bold bg-black/75 text-white px-2 py-0.5 rounded-full uppercase tracking-wider">Store Bill</span>
                          </div>
                        )}

                        {/* Store Photo */}
                        {signedUrls.store_photo_url && (
                          <div className="group relative border border-border bg-surface-lowest rounded-2xl overflow-hidden aspect-[4/3] flex flex-col justify-between">
                            <img src={signedUrls.store_photo_url} alt="Store Photo" className="object-cover w-full h-full" />
                            <div className="absolute inset-0 bg-black/60 opacity-0 group-hover:opacity-100 transition flex items-center justify-center gap-3">
                              <a href={signedUrls.store_photo_url} target="_blank" rel="noopener noreferrer" className="p-2 bg-white rounded-full hover:scale-105 transition shadow-sm">
                                <ExternalLink className="w-4 h-4 text-text-primary" />
                              </a>
                            </div>
                            <span className="absolute bottom-2 left-2 text-[9px] font-bold bg-black/75 text-white px-2 py-0.5 rounded-full uppercase tracking-wider">Store Photo</span>
                          </div>
                        )}
                      </div>
                    )}
                  </div>

                  {/* Admin Notes */}
                  <div className="space-y-2 pt-2 border-t border-border">
                    <Typography variant="label" className="text-text-secondary uppercase tracking-wider text-[10px] font-bold">Admin Notes</Typography>
                    <textarea
                      value={notes}
                      onChange={e => setNotes(e.target.value)}
                      rows={3}
                      placeholder="Add private verification reviews, findings or notes..."
                      className="w-full p-3 bg-surface-lowest border border-border rounded-xl focus:ring-2 focus:ring-brand-primary/20 focus:border-brand-primary outline-none transition text-xs text-text-primary resize-none"
                    />
                    <Button 
                      onClick={handleSaveNotes} 
                      loading={savingNotes}
                      variant="secondary" 
                      className="w-full text-xs h-8 rounded-full"
                    >
                      Save Notes
                    </Button>
                  </div>
                </div>

                {/* Main Process Actions */}
                <div className="border-t border-border pt-4 grid grid-cols-3 gap-2">
                  <Button 
                    variant="outline" 
                    className="text-red-600 border-red-200 hover:bg-red-50 text-xs h-9 px-3 rounded-full gap-1"
                    onClick={() => setShowRejectModal(true)}
                  >
                    <X className="w-3.5 h-3.5" /> Reject
                  </Button>
                  
                  <Button 
                    variant="secondary" 
                    className="text-sky-600 border-sky-200 hover:bg-sky-50 text-xs h-9 px-3 rounded-full gap-1"
                    onClick={() => setShowScheduleModal(true)}
                  >
                    <Calendar className="w-3.5 h-3.5" /> Call
                  </Button>
                  
                  <Button 
                    variant="success" 
                    className="text-white text-xs h-9 px-3 rounded-full gap-1 bg-emerald-600"
                    onClick={() => handleApproveKYC(selectedApp)}
                    loading={processingAppId === selectedApp.id}
                  >
                    <Check className="w-3.5 h-3.5" /> Approve
                  </Button>
                </div>
              </Card>
            ) : (
              <div className="bg-surface-lowest border-2 border-dashed border-border rounded-3xl p-12 text-center text-text-faint flex flex-col items-center justify-center">
                <User className="w-12 h-12 mb-3 opacity-20" />
                <p className="text-xs font-semibold leading-relaxed max-w-[200px]">Select a store row to view full address, documents, secure passkey, and execute operations.</p>
              </div>
            )}
          </div>
        </div>

      {/* Video Call Scheduling Modal */}
      {showScheduleModal && selectedApp && (
        <div className="fixed inset-0 z-50 flex items-center justify-center p-4 bg-black/60 backdrop-blur-sm animate-in fade-in duration-200">
          <form onSubmit={handleScheduleCall} className="bg-card border border-border rounded-3xl shadow-2xl w-full max-w-md overflow-hidden animate-in zoom-in-95 duration-200">
            <div className="p-6 border-b border-border flex items-center justify-between bg-sky-50/30 dark:bg-sky-950/10">
              <h3 className="text-md font-bold text-sky-800 dark:text-sky-400 flex items-center gap-2">
                <Video className="w-5 h-5" /> Schedule Verification Call
              </h3>
              <button type="button" onClick={() => setShowScheduleModal(false)} className="text-text-faint hover:text-text-primary transition">
                <X className="w-6 h-6" />
              </button>
            </div>
            <div className="p-6 space-y-4">
              <div className="space-y-1.5">
                <label className="text-xs font-bold text-text-secondary uppercase tracking-wider">Scheduled Date & Time *</label>
                <input 
                  type="datetime-local" 
                  required 
                  value={callTime}
                  onChange={e => setCallTime(e.target.value)}
                  className="w-full h-11 px-4 bg-background border border-border rounded-xl focus:ring-2 focus:ring-brand-primary/20 focus:border-brand-primary outline-none transition text-sm text-text-primary"
                />
              </div>

              <div className="space-y-1.5">
                <label className="text-xs font-bold text-text-secondary uppercase tracking-wider">Video Call Link (Google Meet / Zoom) *</label>
                <input 
                  type="url" 
                  required 
                  value={callLink}
                  onChange={e => setCallLink(e.target.value)}
                  placeholder="https://meet.google.com/abc-defg-hij"
                  className="w-full h-11 px-4 bg-background border border-border rounded-xl focus:ring-2 focus:ring-brand-primary/20 focus:border-brand-primary outline-none transition text-sm text-text-primary"
                />
              </div>

              <p className="text-[10px] text-text-secondary leading-relaxed font-sans pt-1">
                📅 This sets the status to <span className="font-bold text-text-primary">VIDEO_CALL_SCHEDULED</span> and sends a realtime alert to the owner dashboard with the link and scheduled call time.
              </p>

              <div className="pt-4 flex gap-3">
                <Button 
                  type="button"
                  variant="ghost" 
                  className="flex-1 rounded-full"
                  onClick={() => setShowScheduleModal(false)}
                >
                  Cancel
                </Button>
                <Button 
                  type="submit"
                  variant="primary" 
                  className="flex-1 bg-sky-600 hover:bg-sky-700 text-white rounded-full"
                  loading={scheduling}
                >
                  Confirm & Schedule
                </Button>
              </div>
            </div>
          </form>
        </div>
      )}

      {/* KYC Rejection Reason Modal */}
      {showRejectModal && selectedApp && (
        <div className="fixed inset-0 z-50 flex items-center justify-center p-4 bg-black/60 backdrop-blur-sm animate-in fade-in duration-200">
          <div className="bg-card border border-border rounded-3xl shadow-2xl w-full max-w-md overflow-hidden animate-in zoom-in-95 duration-200">
            <div className="p-6 border-b border-border flex items-center justify-between bg-red-50/30 dark:bg-red-950/10">
              <h3 className="text-md font-bold text-red-700 dark:text-red-400 flex items-center gap-2">
                <ShieldAlert className="w-5 h-5" /> Reject KYC Submission
              </h3>
              <button onClick={() => setShowRejectModal(false)} className="text-text-faint hover:text-text-primary transition">
                <X className="w-6 h-6" />
              </button>
            </div>
            <div className="p-6 space-y-4">
              <p className="text-text-secondary text-xs font-sans leading-relaxed">
                Please provide a precise rejection feedback. The owner will see this and can modify details to re-apply.
              </p>
              <textarea
                value={rejectionReason}
                onChange={(e) => setRejectionReason(e.target.value)}
                placeholder="e.g. Aadhaar image is blurry, passkey mismatch, or store front electricity bill is expired/invalid."
                className="w-full h-32 p-4 bg-background border border-border rounded-xl focus:ring-2 focus:ring-red-500/20 focus:border-red-500 outline-none transition text-sm text-text-primary resize-none"
              />
              <div className="pt-4 flex gap-3">
                <Button 
                  variant="ghost" 
                  className="flex-1 rounded-full"
                  onClick={() => setShowRejectModal(false)}
                >
                  Cancel
                </Button>
                <Button 
                  variant="primary" 
                  className="flex-1 bg-red-600 hover:bg-red-700 text-white rounded-full"
                  onClick={handleRejectKYC}
                  loading={rejecting}
                >
                  Confirm Rejection
                </Button>
              </div>
            </div>
          </div>
        </div>
      )}
    </div>
  );
}
