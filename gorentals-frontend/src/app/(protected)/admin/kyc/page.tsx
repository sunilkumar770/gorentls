"use client";

import { useState, useEffect, useCallback } from "react";
import { usePathname, useRouter } from "next/navigation";
import { toast } from "react-hot-toast";
import {
  ShieldCheck, ShieldAlert, Check, X,
  Search, ExternalLink, Loader2, User, Mail,
  FileText, ChevronRight, Download, ZoomIn
} from "lucide-react";
import { adminService } from "@/services/admin";
import { supabase } from "@/lib/supabase";
import { Button } from "@/components/ui/Button";
import { useDebouncedRealtime } from "@/hooks/useDebouncedRealtime";
import { getKYCDocumentSignedUrlAction, verifyRenterKYCAction } from "@/app/actions/admin";

interface KYCUser {
  id: string;
  fullName: string;
  email: string;
  kycStatus: string;
  kycDocumentType: string;
  kycDocumentId: string;
  kycDocumentUrl: string;
  createdAt: string;
}

export default function AdminKYCPage() {
  const [users, setUsers] = useState<KYCUser[]>([]);
  const [loading, setLoading] = useState(true);
  const [selectedUser, setSelectedUser] = useState<KYCUser | null>(null);
  const [rejectionReason, setRejectionReason] = useState("");
  const [showRejectModal, setShowRejectModal] = useState(false);
  const [processing, setProcessing] = useState<string | null>(null);
  const [search, setSearch] = useState("");
  const [signedUrl, setSignedUrl] = useState<string>("");
  const [loadingSignedUrl, setLoadingSignedUrl] = useState(false);

  useEffect(() => {
    async function loadSignedUrl() {
      if (!selectedUser || !selectedUser.kycDocumentUrl) {
        setSignedUrl("");
        return;
      }
      setLoadingSignedUrl(true);
      try {
        const res = await getKYCDocumentSignedUrlAction(selectedUser.kycDocumentUrl);
        if (res.error) {
          throw new Error(res.error);
        }
        setSignedUrl(res.signedUrl || selectedUser.kycDocumentUrl);
      } catch (err: any) {
        console.error("Failed to load signed URL for KYC document:", err);
        toast.error(err?.message || "Could not load secure KYC document URL");
        setSignedUrl(selectedUser.kycDocumentUrl);
      } finally {
        setLoadingSignedUrl(false);
      }
    }
    loadSignedUrl();
  }, [selectedUser]);

  const pathname = usePathname();
  const router = useRouter();

  // Redirect to unified Control Center if accessed directly
  useEffect(() => {
    if (pathname === '/admin/kyc') {
      router.replace('/admin?tab=kyc');
    }
  }, [pathname, router]);

  const fetchPendingKYC = useCallback(async () => {
    setLoading(true);
    try {
      const { data, error } = await supabase
        .from('users')
        .select('id, full_name, email, created_at, user_profiles!inner(kyc_status, kyc_document_type, kyc_document_id, kyc_document_url)')
        .in('user_type', ['RENTER', 'ROLE_RENTER'])
        .eq('user_profiles.kyc_status', 'SUBMITTED')
        .order('created_at', { ascending: true });

      if (error) throw error;

      setUsers((data || []).map((u: any) => {
        const profile = Array.isArray(u.user_profiles) ? u.user_profiles[0] : u.user_profiles;
        return {
          id: u.id,
          fullName: u.full_name || 'User',
          email: u.email || '',
          kycStatus: profile?.kyc_status || 'SUBMITTED',
          kycDocumentType: profile?.kyc_document_type || '',
          kycDocumentId: profile?.kyc_document_id || '',
          kycDocumentUrl: profile?.kyc_document_url || '',
          createdAt: u.created_at,
        };
      }));
    } catch (err: any) {
      console.error('Error loading pending renter KYC requests:', err);
      toast.error(err?.message || "Failed to load pending KYC requests");
    } finally {
      setLoading(false);
    }
  }, []);

  useDebouncedRealtime('realtime:user_kyc', [{ table: 'user_profiles' }], fetchPendingKYC);

  useEffect(() => {
    fetchPendingKYC();
  }, [fetchPendingKYC]);

  const handleApprove = async (userId: string) => {
    setProcessing(userId);
    try {
      const res = await verifyRenterKYCAction(userId);
      if (res?.error) throw new Error(res.error);
      toast.success("User verified successfully");
      setUsers(prev => prev.filter(u => u.id !== userId));
      if (selectedUser?.id === userId) setSelectedUser(null);
    } catch (err: any) {
      toast.error(err?.message || "Approval failed");
    } finally {
      setProcessing(null);
    }
  };

  const handleReject = async () => {
    if (!selectedUser || !rejectionReason.trim()) {
      toast.error("Please provide a rejection reason");
      return;
    }

    setProcessing(selectedUser.id);
    try {
      await adminService.rejectUserKYC(selectedUser.id, rejectionReason);
      toast.success("KYC rejected with feedback");
      setUsers(prev => prev.filter(u => u.id !== selectedUser.id));
      setSelectedUser(null);
      setShowRejectModal(false);
      setRejectionReason("");
    } catch (err: any) {
      toast.error(err.message || "Rejection failed");
    } finally {
      setProcessing(null);
    }
  };

  const filteredUsers = users.filter(user => 
    user.fullName.toLowerCase().includes(search.toLowerCase()) || 
    user.email.toLowerCase().includes(search.toLowerCase())
  );

  return (
    <div className="space-y-6 animate-in fade-in duration-normal">
      {/* Sub-Header / Filters */}
      <div className="flex flex-col md:flex-row md:items-center justify-between gap-6 pb-2 border-b border-[var(--border)]">
        <div>
          <h2 className="text-xl font-display font-bold text-[var(--text)]">User KYC Submissions</h2>
          <p className="text-xs text-[var(--text-muted)] mt-1">Review renter identity verifications.</p>
        </div>
        <div className="flex items-center gap-3">
          <div className="bg-card border border-[var(--border)] rounded-[var(--r-md)] px-4 py-2 flex items-center gap-2 shadow-sm focus-within:ring-2 focus-within:ring-[var(--primary)] transition-all">
            <Search className="w-4 h-4 text-[var(--text-faint)]" />
            <input 
              placeholder="Search users..." 
              value={search}
              onChange={(e) => setSearch(e.target.value)}
              className="bg-transparent border-none outline-none text-sm w-48 md:w-64"
            />
          </div>
        </div>
      </div>

      <div className="grid grid-cols-1 lg:grid-cols-12 gap-8">
        {/* List View */}
        <div className="lg:col-span-7 xl:col-span-8 space-y-4">
          <div className="bg-card rounded-[var(--r-xl)] border border-[var(--border)] shadow-sm overflow-hidden">
            <div className="px-6 py-4 border-b border-[var(--border)] bg-[var(--bg-faint)] flex items-center justify-between">
              <h3 className="text-sm font-bold uppercase tracking-wider text-[var(--text-faint)]">Pending Verifications</h3>
              <span className="px-2.5 py-0.5 bg-[var(--primary-light)] text-[var(--primary)] rounded-full text-xs font-bold">
                {filteredUsers.length} Requests
              </span>
            </div>

            {loading ? (
              <div className="p-20 flex flex-col items-center justify-center gap-4 text-[var(--text-faint)]">
                <Loader2 className="w-10 h-10 animate-spin text-[var(--primary)]" />
                <span className="font-medium">Fetching pending requests...</span>
              </div>
            ) : filteredUsers.length === 0 ? (
              <div className="p-20 flex flex-col items-center justify-center text-center">
                <div className="w-16 h-16 bg-gray-100 rounded-full flex items-center justify-center mb-4">
                  <Check className="w-8 h-8 text-gray-400" />
                </div>
                <h3 className="text-lg font-bold text-[var(--text)]">All Caught Up!</h3>
                <p className="text-[var(--text-muted)] max-w-xs mx-auto">No pending KYC verifications match search.</p>
              </div>
            ) : (
              <div className="divide-y divide-[var(--border)]">
                {filteredUsers.map((user) => (
                  <div 
                    key={user.id}
                    onClick={() => setSelectedUser(user)}
                    className={`p-5 flex items-center justify-between hover:bg-[var(--primary-light)]/30 cursor-pointer transition-colors ${selectedUser?.id === user.id ? 'bg-[var(--primary-light)]/50 border-l-4 border-l-[var(--primary)]' : ''}`}
                  >
                    <div className="flex items-center gap-4">
                      <div className="w-12 h-12 bg-card border border-[var(--border)] rounded-full flex items-center justify-center font-bold text-[var(--primary)] shadow-sm">
                        {user.fullName.charAt(0).toUpperCase()}
                      </div>
                      <div>
                        <div className="font-bold text-[var(--text)]">{user.fullName}</div>
                        <div className="text-xs text-[var(--text-muted)] flex items-center gap-2">
                          <Mail className="w-3 h-3" /> {user.email}
                        </div>
                      </div>
                    </div>
                    <div className="flex items-center gap-6">
                      <div className="hidden md:block text-right">
                        <div className="text-xs font-bold text-[var(--text-faint)] uppercase tracking-tight">Document</div>
                        <div className="text-xs font-medium text-[var(--text-muted)]">{user.kycDocumentType}</div>
                      </div>
                      <ChevronRight className="w-5 h-5 text-[var(--text-faint)]" />
                    </div>
                  </div>
                ))}
              </div>
            )}
          </div>
        </div>

        {/* Review Panel */}
        <div className="lg:col-span-5 xl:col-span-4">
          <div className="sticky top-6">
            {selectedUser ? (
              <div className="bg-card rounded-[var(--r-xl)] border border-[var(--border)] shadow-md overflow-hidden animate-in fade-in slide-in-from-right-4 duration-500">
                {/* User Profile Header */}
                <div className="p-6 border-b border-[var(--border)]">
                  <div className="flex items-start justify-between mb-4">
                    <div className="w-16 h-16 bg-[var(--primary-light)] text-[var(--primary)] rounded-2xl flex items-center justify-center font-bold text-2xl shadow-inner">
                      {selectedUser.fullName.charAt(0).toUpperCase()}
                    </div>
                  </div>
                  <h2 className="text-xl font-bold text-[var(--text)]">{selectedUser.fullName}</h2>
                  <p className="text-sm text-[var(--text-muted)] mb-4">{selectedUser.email}</p>
                  
                  <div className="grid grid-cols-2 gap-4">
                    <div className="bg-[var(--bg-faint)] p-3 rounded-[var(--r-md)] border border-[var(--border)]">
                      <div className="text-[10px] font-bold text-[var(--text-faint)] uppercase mb-1">Doc Type</div>
                      <div className="text-xs font-bold text-[var(--text)]">{selectedUser.kycDocumentType}</div>
                    </div>
                    <div className="bg-[var(--bg-faint)] p-3 rounded-[var(--r-md)] border border-[var(--border)]">
                      <div className="text-[10px] font-bold text-[var(--text-faint)] uppercase mb-1">ID Number</div>
                      <div className="text-xs font-bold text-[var(--text)]">{selectedUser.kycDocumentId}</div>
                    </div>
                  </div>
                </div>

                {/* Document Preview */}
                <div className="p-6">
                  <div className="flex items-center justify-between mb-3">
                    <h3 className="text-sm font-bold text-[var(--text)] flex items-center gap-2">
                      <FileText className="w-4 h-4 text-[var(--primary)]" />
                      Verification Document
                    </h3>
                    {loadingSignedUrl ? (
                      <span className="text-xs text-[var(--text-faint)]">Generating secure preview...</span>
                    ) : (
                      <a 
                        href={signedUrl} 
                        target="_blank" 
                        rel="noopener noreferrer"
                        className="text-xs font-bold text-[var(--primary)] flex items-center gap-1 hover:underline"
                      >
                        Open Full <ExternalLink className="w-3 h-3" />
                      </a>
                    )}
                  </div>
                  <div className="relative group rounded-[var(--r-lg)] border border-[var(--border)] overflow-hidden aspect-[4/3] bg-gray-100 flex items-center justify-center">
                    {loadingSignedUrl ? (
                      <Loader2 className="w-8 h-8 animate-spin text-[var(--primary)]" />
                    ) : signedUrl ? (
                      <>
                        <img 
                          src={signedUrl} 
                          alt="KYC verification document" 
                          className="w-full h-full object-cover"
                        />
                        <div className="absolute inset-0 bg-black/40 opacity-0 group-hover:opacity-100 transition-opacity flex items-center justify-center gap-4">
                          <button
                            type="button"
                            aria-label="Open KYC document preview"
                            onClick={() => window.open(signedUrl, '_blank', 'noopener,noreferrer')}
                            className="bg-card p-2 rounded-full shadow-lg transform hover:scale-110 transition-transform"
                          >
                            <ZoomIn className="w-5 h-5 text-[var(--text)]" />
                          </button>
                          <a 
                            href={signedUrl} 
                            download 
                            className="bg-card p-2 rounded-full shadow-lg transform hover:scale-110 transition-transform"
                          >
                            <Download className="w-5 h-5 text-[var(--text)]" />
                          </a>
                        </div>
                      </>
                    ) : (
                      <span className="text-sm text-[var(--text-faint)]">No document preview</span>
                    )}
                  </div>
                </div>

                {/* Actions */}
                <div className="p-6 bg-[var(--bg-faint)] border-t border-[var(--border)] grid grid-cols-2 gap-4">
                  <Button 
                    variant="outline" 
                    className="w-full text-red-600 border-red-200 hover:bg-red-50 gap-2"
                    onClick={() => setShowRejectModal(true)}
                    disabled={processing === selectedUser.id}
                  >
                    <X className="w-4 h-4" /> Reject
                  </Button>
                  <Button 
                    variant="primary" 
                    className="w-full gradient-teal gap-2"
                    onClick={() => handleApprove(selectedUser.id)}
                    loading={processing === selectedUser.id}
                  >
                    <Check className="w-4 h-4" /> Approve
                  </Button>
                </div>
              </div>
            ) : (
              <div className="bg-[var(--bg-card)] rounded-[var(--r-xl)] border-2 border-dashed border-[var(--border)] p-12 text-center text-[var(--text-faint)]">
                <User className="w-12 h-12 mx-auto mb-4 opacity-20" />
                <p className="font-medium">Select a request to review the documents and verification details.</p>
              </div>
            )}
          </div>
        </div>
      </div>

      {/* Rejection Modal */}
      {showRejectModal && (
        <div className="fixed inset-0 z-50 flex items-center justify-center p-4 bg-black/60 backdrop-blur-sm animate-in fade-in duration-300">
          <div className="bg-card rounded-[var(--r-xl)] shadow-2xl w-full max-w-md overflow-hidden">
            <div className="p-6 border-b border-[var(--border)] flex items-center justify-between bg-red-50/50">
              <h3 className="text-lg font-bold text-red-700 flex items-center gap-2">
                <ShieldAlert className="w-5 h-5" /> Reject Verification
              </h3>
              <button onClick={() => setShowRejectModal(false)} className="text-gray-400 hover:text-gray-600 transition-colors">
                <X className="w-6 h-6" />
              </button>
            </div>
            <div className="p-6">
              <p className="text-[var(--text-muted)] text-sm mb-6">
                Please provide a clear reason why this verification is being rejected. This will be visible to the user.
              </p>
              <textarea
                value={rejectionReason}
                onChange={(e) => setRejectionReason(e.target.value)}
                placeholder="e.g. Document image is blurry, expired ID, or mismatching information."
                className="w-full h-32 p-4 bg-[var(--bg)] border border-[var(--border)] rounded-[var(--r-lg)] focus:outline-none focus:ring-2 focus:ring-red-500/20 focus:border-red-500 transition-all resize-none text-sm"
              />
              <div className="mt-8 flex gap-3">
                <Button 
                  variant="ghost" 
                  className="flex-1"
                  onClick={() => setShowRejectModal(false)}
                >
                  Cancel
                </Button>
                <Button 
                  variant="primary" 
                  className="flex-1 bg-red-600 hover:bg-red-700"
                  onClick={handleReject}
                  loading={processing === selectedUser?.id}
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
