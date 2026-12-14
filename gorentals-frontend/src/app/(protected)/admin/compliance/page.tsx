'use client';

import React, { useState, useEffect, useTransition } from 'react';
import {
  ShieldCheck,
  AlertTriangle,
  Clock,
  CheckCircle,
  XCircle,
  Search,
  ExternalLink,
  Eye,
  FileText,
  UserCheck,
  RefreshCw,
  Building2,
  CreditCard,
  History,
  AlertCircle,
  FileCheck2,
  Lock,
} from 'lucide-react';
import { Badge } from '@/components/ui/Badge';
import { Button } from '@/components/ui/Button';
import toast from 'react-hot-toast';

interface QueueItem {
  ownerId: string;
  userId: string;
  legalName: string;
  tradeName: string | null;
  legalEntityType: string;
  onboardingStatus: string;
  marketplaceStatus: string;
  phone: string | null;
  email: string | null;
  submittedAt: string;
  currentDecision: {
    id: string;
    decision: string;
    derivedSegment: string;
    reasons: string[];
    ruleVersion: string;
    effectiveFrom: string;
  } | null;
  taxProfile: {
    panLast4: string;
    panHolderName: string;
    isVerified: boolean;
  } | null;
  primaryGstin: string | null;
  gstStatus: string;
  gstCount: number;
  bankAccount: {
    last4: string;
    ifsc: string;
    bankName: string;
    verificationStatus: string;
  } | null;
  collectionArrangement: {
    requestedModel: string;
    effectiveModel: string;
    collectionStatus: string;
  } | null;
  kycCase: {
    status: string;
    riskScore: number;
  } | null;
  factsSnapshot: any;
  providerSnapshots: Array<{
    type: string;
    status: string;
    provider: string;
    verifiedAt: string;
    snapshot: any;
  }>;
}

interface OwnerDetail {
  owner: {
    id: string;
    userId: string;
    legalName: string;
    tradeName: string | null;
    legalEntityType: string;
    onboardingStatus: string;
    marketplaceStatus: string;
    phone: string | null;
    email: string | null;
    createdAt: string;
    updatedAt: string;
  };
  addresses: any[];
  taxProfiles: any[];
  currentTaxProfile: any;
  gstRegistrations: any[];
  bankAccounts: any[];
  collectionArrangement: any;
  documents: Array<{
    id: string;
    documentType: string;
    fileName: string;
    fileSizeBytes: number;
    mimeType: string;
    status: string;
    rejectionReason: string | null;
    storagePath: string;
    signedUrl: string | null;
    signedUrlExpiresInSeconds: number;
    createdAt: string;
  }>;
  consents: any[];
  decisionsHistory: any[];
  activeDecision: any;
  verificationEvents: any[];
  verificationResults: any[];
}

export default function AdminCompliancePage() {
  const [queue, setQueue] = useState<QueueItem[]>([]);
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState<string | null>(null);
  const [statusFilter, setStatusFilter] = useState<string>('ALL');
  const [searchQuery, setSearchQuery] = useState<string>('');

  // Selected owner for detail view
  const [selectedOwnerId, setSelectedOwnerId] = useState<string | null>(null);
  const [ownerDetail, setOwnerDetail] = useState<OwnerDetail | null>(null);
  const [detailLoading, setDetailLoading] = useState(false);

  // Action dialog state
  const [actionType, setActionType] = useState<'approve' | 'reject' | 'request_info' | 'suspend' | null>(null);
  const [actionReason, setActionReason] = useState<string>('');
  const [actionNotes, setActionNotes] = useState<string>('');
  const [actionSubmitting, setActionSubmitting] = useState(false);
  const [actionError, setActionError] = useState<string | null>(null);
  const [actionSuccess, setActionSuccess] = useState<string | null>(null);

  // Document preview state
  const [previewDoc, setPreviewDoc] = useState<{
    id: string;
    url: string | null;
    fileName: string;
    mimeType: string;
  } | null>(null);
  const [previewLoading, setPreviewLoading] = useState(false);

  // Fetch queue
  const fetchQueue = async () => {
    setLoading(true);
    setError(null);
    try {
      const url = statusFilter === 'ALL'
        ? '/api/admin/compliance/queue'
        : `/api/admin/compliance/queue?status=${statusFilter}`;
      const res = await fetch(url);
      const data = await res.json().catch(() => ({}));
      if (!res.ok || !data.success) {
        throw new Error(data.error || 'Failed to fetch compliance queue');
      }
      setQueue(data.queue || []);
    } catch (err: any) {
      setError(err.message || 'Error loading review queue');
    } finally {
      setLoading(false);
    }
  };

  useEffect(() => {
    fetchQueue();
  }, [statusFilter]);

  // Fetch owner detail
  const openOwnerDetail = async (ownerId: string) => {
    setSelectedOwnerId(ownerId);
    setDetailLoading(true);
    setActionError(null);
    setActionSuccess(null);
    try {
      const res = await fetch(`/api/admin/compliance/${ownerId}`);
      const data = await res.json().catch(() => ({}));
      if (!res.ok || !data.success) {
        throw new Error(data.error || 'Failed to fetch owner details');
      }
      setOwnerDetail(data);
    } catch (err: any) {
      setActionError(err.message || 'Error loading owner detail');
    } finally {
      setDetailLoading(false);
    }
  };

  // Fetch short-lived signed URL for document
  const previewDocument = async (docId: string, fileName: string, mimeType: string, existingSignedUrl?: string | null) => {
    if (existingSignedUrl) {
      setPreviewDoc({ id: docId, url: existingSignedUrl, fileName, mimeType });
      return;
    }
    setPreviewLoading(true);
    try {
      const res = await fetch('/api/admin/compliance/document-url', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ documentId: docId, expiresInSeconds: 180 }),
      });
      const data = await res.json().catch(() => ({}));
      if (!res.ok || !data.success) {
        throw new Error(data.error || 'Failed to generate document URL');
      }
      setPreviewDoc({ id: docId, url: data.signedUrl, fileName, mimeType });
    } catch (err: any) {
      toast.error(`Could not load document preview: ${err.message}`);
    } finally {
      setPreviewLoading(false);
    }
  };

  // Submit compliance action
  const handleActionSubmit = async () => {
    if (!actionType || !selectedOwnerId) return;
    if (!actionReason.trim()) {
      setActionError('Mandatory reason is required for every compliance action.');
      return;
    }

    setActionSubmitting(true);
    setActionError(null);
    try {
      const res = await fetch(`/api/admin/compliance/${selectedOwnerId}/action`, {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({
          action: actionType,
          reason: actionReason.trim(),
          notes: actionNotes.trim() || undefined,
        }),
      });

      const data = await res.json().catch(() => ({}));
      if (!res.ok || !data.success) {
        throw new Error(data.error || 'Action failed to execute');
      }

      setActionSuccess(`Successfully applied action '${actionType.toUpperCase()}'! New status: ${data.onboardingStatus}`);
      setActionType(null);
      setActionReason('');
      setActionNotes('');

      // Refresh detail and queue
      await openOwnerDetail(selectedOwnerId);
      await fetchQueue();
    } catch (err: any) {
      setActionError(err.message || 'Action failed');
    } finally {
      setActionSubmitting(false);
    }
  };

  // Filtered queue items
  const filteredQueue = queue.filter((item) => {
    if (!searchQuery.trim()) return true;
    const q = searchQuery.toLowerCase();
    return (
      item.legalName?.toLowerCase().includes(q) ||
      item.tradeName?.toLowerCase().includes(q) ||
      item.ownerId?.toLowerCase().includes(q) ||
      item.primaryGstin?.toLowerCase().includes(q) ||
      item.taxProfile?.panLast4?.includes(q)
    );
  });

  return (
    <div className="space-y-6">
      {/* Top Header */}
      <div className="flex flex-col sm:flex-row justify-between items-start sm:items-center gap-4 border-b border-border pb-5">
        <div>
          <h1 className="text-2xl font-bold tracking-tight text-foreground flex items-center gap-2">
            <ShieldCheck className="w-7 h-7 text-primary" />
            Compliance Review & Gates Console
          </h1>
          <p className="text-sm text-muted-foreground mt-1">
            Authoritative append-only review queue for Owner Onboarding, statutory GST, PAN & platform collection gates.
          </p>
        </div>
        <Button
          variant="outline"
          size="sm"
          onClick={fetchQueue}
          disabled={loading}
          className="flex items-center gap-1.5"
        >
          <RefreshCw className={`w-4 h-4 ${loading ? 'animate-spin' : ''}`} />
          Refresh Queue
        </Button>
      </div>

      {/* Metrics Row */}
      <div className="grid grid-cols-2 md:grid-cols-4 gap-4">
        <div className="p-4 rounded-xl border border-border bg-card">
          <div className="flex items-center justify-between text-muted-foreground text-xs font-medium">
            <span>PENDING SUBMISSION</span>
            <Clock className="w-4 h-4 text-amber-500" />
          </div>
          <div className="text-2xl font-bold mt-2">
            {queue.filter((q) => q.onboardingStatus === 'SUBMITTED').length}
          </div>
        </div>
        <div className="p-4 rounded-xl border border-border bg-card">
          <div className="flex items-center justify-between text-muted-foreground text-xs font-medium">
            <span>UNDER MANUAL REVIEW</span>
            <AlertTriangle className="w-4 h-4 text-orange-500" />
          </div>
          <div className="text-2xl font-bold mt-2">
            {queue.filter((q) => q.onboardingStatus === 'UNDER_REVIEW').length}
          </div>
        </div>
        <div className="p-4 rounded-xl border border-border bg-card">
          <div className="flex items-center justify-between text-muted-foreground text-xs font-medium">
            <span>APPROVED OWNERS</span>
            <CheckCircle className="w-4 h-4 text-emerald-500" />
          </div>
          <div className="text-2xl font-bold mt-2">
            {queue.filter((q) => q.onboardingStatus === 'APPROVED').length}
          </div>
        </div>
        <div className="p-4 rounded-xl border border-border bg-card">
          <div className="flex items-center justify-between text-muted-foreground text-xs font-medium">
            <span>SUSPENDED / REJECTED</span>
            <XCircle className="w-4 h-4 text-rose-500" />
          </div>
          <div className="text-2xl font-bold mt-2">
            {queue.filter((q) => q.onboardingStatus === 'SUSPENDED' || q.onboardingStatus === 'REJECTED').length}
          </div>
        </div>
      </div>

      {/* Controls & Filter Bar */}
      <div className="flex flex-col sm:flex-row gap-3 items-stretch sm:items-center justify-between">
        {/* Status Filters */}
        <div className="flex items-center gap-1.5 overflow-x-auto pb-1 sm:pb-0">
          {['ALL', 'SUBMITTED', 'UNDER_REVIEW', 'APPROVED', 'REJECTED', 'SUSPENDED'].map((st) => (
            <button
              key={st}
              onClick={() => setStatusFilter(st)}
              className={`px-3 py-1.5 rounded-lg text-xs font-medium transition-colors ${
                statusFilter === st
                  ? 'bg-primary text-primary-foreground shadow-sm'
                  : 'bg-muted/60 text-muted-foreground hover:bg-muted'
              }`}
            >
              {st.replace('_', ' ')}
            </button>
          ))}
        </div>

        {/* Search */}
        <div className="relative w-full sm:w-72">
          <Search className="w-4 h-4 absolute left-3 top-1/2 -translate-y-1/2 text-muted-foreground" />
          <input
            type="text"
            placeholder="Search name, PAN, GSTIN, ID..."
            value={searchQuery}
            onChange={(e) => setSearchQuery(e.target.value)}
            className="w-full pl-9 pr-3 py-1.5 text-xs rounded-lg border border-border bg-background focus:outline-none focus:ring-1 focus:ring-primary"
          />
        </div>
      </div>

      {/* Error state */}
      {error && (
        <div className="p-4 rounded-xl border border-destructive/20 bg-destructive/10 text-destructive text-sm flex items-center gap-2">
          <AlertCircle className="w-4 h-4" />
          <span>{error}</span>
        </div>
      )}

      {/* Queue Table */}
      <div className="rounded-xl border border-border bg-card overflow-hidden shadow-sm">
        <div className="overflow-x-auto">
          <table className="w-full text-left text-xs">
            <thead className="bg-muted/40 border-b border-border text-muted-foreground font-semibold">
              <tr>
                <th className="py-3 px-4">Owner & Entity</th>
                <th className="py-3 px-4">Onboarding Status</th>
                <th className="py-3 px-4">Tax / GST Verification</th>
                <th className="py-3 px-4">Bank & Collection</th>
                <th className="py-3 px-4">Submitted Date</th>
                <th className="py-3 px-4 text-right">Actions</th>
              </tr>
            </thead>
            <tbody className="divide-y divide-border">
              {loading ? (
                <tr>
                  <td colSpan={6} className="py-12 text-center text-muted-foreground">
                    <RefreshCw className="w-6 h-6 animate-spin mx-auto mb-2 text-primary" />
                    Loading compliance queue...
                  </td>
                </tr>
              ) : filteredQueue.length === 0 ? (
                <tr>
                  <td colSpan={6} className="py-12 text-center text-muted-foreground">
                    No compliance records found matching current criteria.
                  </td>
                </tr>
              ) : (
                filteredQueue.map((item) => (
                  <tr key={item.ownerId} className="hover:bg-muted/20 transition-colors">
                    <td className="py-3.5 px-4">
                      <div className="font-semibold text-foreground">{item.legalName}</div>
                      {item.tradeName && (
                        <div className="text-[11px] text-muted-foreground">Trade: {item.tradeName}</div>
                      )}
                      <div className="text-[10px] text-muted-foreground/80 mt-0.5">
                        <span className="font-mono">{item.legalEntityType}</span> &bull; {item.ownerId.slice(0, 8)}...
                      </div>
                    </td>
                    <td className="py-3.5 px-4">
                      <div className="flex flex-col gap-1 items-start">
                        <Badge
                          variant={
                            item.onboardingStatus === 'APPROVED'
                              ? 'success'
                              : item.onboardingStatus === 'SUBMITTED'
                              ? 'info'
                              : item.onboardingStatus === 'UNDER_REVIEW'
                              ? 'warning'
                              : 'error'
                          }
                          size="sm"
                        >
                          {item.onboardingStatus}
                        </Badge>
                        <span className="text-[10px] text-muted-foreground font-mono">
                          Market: {item.marketplaceStatus}
                        </span>
                      </div>
                    </td>
                    <td className="py-3.5 px-4">
                      <div className="space-y-0.5">
                        <div className="flex items-center gap-1.5">
                          <span className="font-mono text-[11px]">
                            PAN: •••• {item.taxProfile?.panLast4 || 'N/A'}
                          </span>
                          {item.taxProfile?.isVerified ? (
                            <span className="text-emerald-600 font-bold text-[10px]">VERIFIED</span>
                          ) : (
                            <span className="text-amber-600 text-[10px]">UNVERIFIED</span>
                          )}
                        </div>
                        <div className="text-[11px] text-muted-foreground">
                          GST: {item.primaryGstin || 'None'} ({item.gstStatus})
                        </div>
                      </div>
                    </td>
                    <td className="py-3.5 px-4">
                      <div className="space-y-0.5">
                        <div className="font-mono text-[11px]">
                          Bank: •••• {item.bankAccount?.last4 || 'N/A'}
                        </div>
                        <div className="text-[10px] text-muted-foreground">
                          Model: {item.collectionArrangement?.requestedModel || 'DIRECT'} &bull; {item.bankAccount?.verificationStatus || 'NONE'}
                        </div>
                      </div>
                    </td>
                    <td className="py-3.5 px-4 text-muted-foreground text-[11px]">
                      {new Date(item.submittedAt).toLocaleDateString('en-IN', {
                        day: 'numeric',
                        month: 'short',
                        year: 'numeric',
                      })}
                    </td>
                    <td className="py-3.5 px-4 text-right">
                      <Button
                        size="sm"
                        variant="primary"
                        onClick={() => openOwnerDetail(item.ownerId)}
                        className="text-xs font-medium"
                      >
                        Review Case
                      </Button>
                    </td>
                  </tr>
                ))
              )}
            </tbody>
          </table>
        </div>
      </div>

      {/* Review Case Modal / Drawer */}
      {selectedOwnerId && (
        <div className="fixed inset-0 z-50 bg-background/80 backdrop-blur-sm flex justify-end">
          <div className="w-full max-w-4xl h-full bg-card border-l border-border shadow-2xl flex flex-col overflow-hidden">
            {/* Modal Header */}
            <div className="p-5 border-b border-border flex items-center justify-between bg-muted/20">
              <div>
                <div className="flex items-center gap-2">
                  <h2 className="text-lg font-bold text-foreground">
                    {ownerDetail?.owner?.legalName || 'Owner Review Case'}
                  </h2>
                  {ownerDetail && (
                    <Badge
                      variant={
                        ownerDetail.owner.onboardingStatus === 'APPROVED'
                          ? 'success'
                          : ownerDetail.owner.onboardingStatus === 'SUBMITTED'
                          ? 'info'
                          : 'warning'
                      }
                      size="sm"
                    >
                      {ownerDetail.owner.onboardingStatus}
                    </Badge>
                  )}
                </div>
                <p className="text-xs text-muted-foreground mt-0.5 font-mono">
                  Owner ID: {selectedOwnerId}
                </p>
              </div>
              <Button
                variant="ghost"
                size="sm"
                onClick={() => {
                  setSelectedOwnerId(null);
                  setOwnerDetail(null);
                  setActionType(null);
                }}
              >
                Close
              </Button>
            </div>

            {/* Modal Body */}
            <div className="flex-1 overflow-y-auto p-6 space-y-6">
              {detailLoading ? (
                <div className="py-20 text-center text-muted-foreground">
                  <RefreshCw className="w-8 h-8 animate-spin mx-auto mb-3 text-primary" />
                  Loading authoritative owner records...
                </div>
              ) : !ownerDetail ? (
                <div className="p-4 text-center text-muted-foreground">
                  Failed to load owner records.
                </div>
              ) : (
                <>
                  {/* Status Banner */}
                  {actionSuccess && (
                    <div className="p-4 rounded-xl border border-emerald-500/20 bg-emerald-500/10 text-emerald-600 text-xs font-medium flex items-center gap-2">
                      <CheckCircle className="w-4 h-4 shrink-0" />
                      <span>{actionSuccess}</span>
                    </div>
                  )}

                  {actionError && (
                    <div className="p-4 rounded-xl border border-destructive/20 bg-destructive/10 text-destructive text-xs font-medium flex items-center gap-2">
                      <AlertCircle className="w-4 h-4 shrink-0" />
                      <span>{actionError}</span>
                    </div>
                  )}

                  {/* Section A: Facts vs Provider Snapshot */}
                  <div className="rounded-xl border border-border p-4 bg-background space-y-3">
                    <h3 className="text-xs font-bold uppercase tracking-wider text-muted-foreground flex items-center gap-1.5">
                      <Building2 className="w-4 h-4 text-primary" />
                      Submitted Facts vs Authoritative Provider Snapshots
                    </h3>
                    <div className="grid grid-cols-1 md:grid-cols-2 gap-4 text-xs">
                      {/* Identity & PAN */}
                      <div className="p-3 rounded-lg border border-border bg-card space-y-1.5">
                        <div className="font-semibold text-foreground">Tax Profile & PAN</div>
                        <div>
                          <span className="text-muted-foreground">Masked PAN:</span> ••••{' '}
                          {ownerDetail.currentTaxProfile?.panLast4 || 'N/A'}
                        </div>
                        <div>
                          <span className="text-muted-foreground">Holder Name:</span>{' '}
                          {ownerDetail.currentTaxProfile?.panHolderName || 'N/A'}
                        </div>
                        <div>
                          <span className="text-muted-foreground">Verification:</span>{' '}
                          {ownerDetail.currentTaxProfile?.is_verified ? (
                            <span className="text-emerald-600 font-bold">VERIFIED</span>
                          ) : (
                            <span className="text-amber-600">PENDING</span>
                          )}
                        </div>
                      </div>

                      {/* GST Registrations */}
                      <div className="p-3 rounded-lg border border-border bg-card space-y-1.5">
                        <div className="font-semibold text-foreground">GST Profile</div>
                        <div>
                          <span className="text-muted-foreground">Registrations Count:</span>{' '}
                          {ownerDetail.gstRegistrations.length}
                        </div>
                        {ownerDetail.gstRegistrations.map((g) => (
                          <div key={g.id} className="font-mono text-[11px] bg-muted/40 p-1 rounded">
                            {g.gstin} (State: {g.state_code}) &bull; {g.verification_status}
                          </div>
                        ))}
                      </div>

                      {/* Bank Details */}
                      <div className="p-3 rounded-lg border border-border bg-card space-y-1.5">
                        <div className="font-semibold text-foreground">Bank Account Details</div>
                        {ownerDetail.bankAccounts.map((b) => (
                          <div key={b.id} className="space-y-0.5">
                            <div>
                              <span className="text-muted-foreground">Account:</span> ••••{' '}
                              {b.account_number_last4} ({b.bank_name})
                            </div>
                            <div>
                              <span className="text-muted-foreground">IFSC:</span> {b.ifsc_code}
                            </div>
                            <div>
                              <span className="text-muted-foreground">Status:</span>{' '}
                              <span className="font-bold">{b.verification_status}</span>
                            </div>
                          </div>
                        ))}
                      </div>

                      {/* Collection Arrangement */}
                      <div className="p-3 rounded-lg border border-border bg-card space-y-1.5">
                        <div className="font-semibold text-foreground">Collection Arrangement</div>
                        <div>
                          <span className="text-muted-foreground">Requested Model:</span>{' '}
                          {ownerDetail.collectionArrangement?.requested_model || 'DIRECT_PAYOUT'}
                        </div>
                        <div>
                          <span className="text-muted-foreground">Effective Model:</span>{' '}
                          {ownerDetail.collectionArrangement?.effective_model || 'DIRECT_PAYOUT'}
                        </div>
                        <div>
                          <span className="text-muted-foreground">Status:</span>{' '}
                          {ownerDetail.collectionArrangement?.collection_status || 'PENDING'}
                        </div>
                      </div>
                    </div>
                  </div>

                  {/* Section B: Uploaded Documents with Signed URL Previews */}
                  <div className="rounded-xl border border-border p-4 bg-background space-y-3">
                    <h3 className="text-xs font-bold uppercase tracking-wider text-muted-foreground flex items-center gap-1.5">
                      <FileCheck2 className="w-4 h-4 text-primary" />
                      Uploaded KYC & Statutory Documents (Private Storage Bucket)
                    </h3>
                    {ownerDetail.documents.length === 0 ? (
                      <p className="text-xs text-muted-foreground">No documents uploaded for this case.</p>
                    ) : (
                      <div className="grid grid-cols-1 sm:grid-cols-2 gap-3">
                        {ownerDetail.documents.map((doc) => (
                          <div
                            key={doc.id}
                            className="p-3 rounded-lg border border-border bg-card flex items-center justify-between gap-3 text-xs"
                          >
                            <div className="min-w-0">
                              <div className="font-medium text-foreground truncate">{doc.fileName}</div>
                              <div className="text-[10px] text-muted-foreground">
                                {doc.documentType} &bull; {(doc.fileSizeBytes / 1024).toFixed(1)} KB
                              </div>
                            </div>
                            <Button
                              size="sm"
                              variant="outline"
                              onClick={() =>
                                previewDocument(doc.id, doc.fileName, doc.mimeType, doc.signedUrl)
                              }
                              disabled={previewLoading}
                              className="shrink-0 text-xs flex items-center gap-1"
                            >
                              <Eye className="w-3.5 h-3.5" />
                              Preview
                            </Button>
                          </div>
                        ))}
                      </div>
                    )}
                  </div>

                  {/* Document Preview Lightbox / Frame */}
                  {previewDoc && (
                    <div className="rounded-xl border border-primary/30 p-4 bg-primary/5 space-y-2">
                      <div className="flex items-center justify-between">
                        <span className="text-xs font-semibold text-foreground flex items-center gap-1.5">
                          <Lock className="w-3.5 h-3.5 text-primary" />
                          Short-Lived Signed Preview (60-300s TTL): {previewDoc.fileName}
                        </span>
                        <div className="flex items-center gap-2">
                          {previewDoc.url && (
                            <a
                              href={previewDoc.url}
                              target="_blank"
                              rel="noopener noreferrer"
                              className="text-xs text-primary hover:underline flex items-center gap-1"
                            >
                              <ExternalLink className="w-3 h-3" />
                              Open in New Tab
                            </a>
                          )}
                          <Button size="sm" variant="ghost" onClick={() => setPreviewDoc(null)}>
                            Dismiss
                          </Button>
                        </div>
                      </div>
                      {previewDoc.url ? (
                        <div className="rounded-lg border border-border bg-background overflow-hidden h-64 flex items-center justify-center">
                          {previewDoc.mimeType.startsWith('image/') ? (
                            <img
                              src={previewDoc.url}
                              alt={previewDoc.fileName || 'Compliance document preview'}
                              className="max-h-full max-w-full object-contain"
                            />
                          ) : (
                            <iframe
                              src={previewDoc.url}
                              title={previewDoc.fileName}
                              className="w-full h-full border-0"
                            />
                          )}
                        </div>
                      ) : (
                        <p className="text-xs text-muted-foreground">Loading preview...</p>
                      )}
                    </div>
                  )}

                  {/* Section C: Decision & Event Audit Trail */}
                  <div className="rounded-xl border border-border p-4 bg-background space-y-3">
                    <h3 className="text-xs font-bold uppercase tracking-wider text-muted-foreground flex items-center gap-1.5">
                      <History className="w-4 h-4 text-primary" />
                      Append-Only Decision & Verification Audit Trail
                    </h3>
                    <div className="space-y-2 max-h-60 overflow-y-auto">
                      {ownerDetail.decisionsHistory.map((dec) => (
                        <div
                          key={dec.id}
                          className="p-2.5 rounded-lg border border-border bg-card text-xs flex items-start justify-between"
                        >
                          <div>
                            <div className="font-semibold text-foreground flex items-center gap-1.5">
                              <span>Decision: {dec.decision}</span>
                              <Badge variant="neutral" size="sm">
                                {dec.derived_segment}
                              </Badge>
                              {dec.effective_to ? (
                                <span className="text-[10px] text-muted-foreground">(Retired)</span>
                              ) : (
                                <span className="text-[10px] text-emerald-600 font-bold">(Active)</span>
                              )}
                            </div>
                            <div className="text-[11px] text-muted-foreground mt-0.5">
                              Reasons: {dec.reasons?.join(', ') || 'None specified'}
                            </div>
                          </div>
                          <div className="text-[10px] text-muted-foreground text-right">
                            {new Date(dec.effective_from).toLocaleString('en-IN')}
                          </div>
                        </div>
                      ))}
                    </div>
                  </div>

                  {/* Section D: Action Execution Panel */}
                  <div className="rounded-xl border border-border p-4 bg-muted/20 space-y-4">
                    <h3 className="text-xs font-bold uppercase tracking-wider text-foreground flex items-center gap-1.5">
                      <UserCheck className="w-4 h-4 text-primary" />
                      Administrative Compliance Action (Mandatory Reason Enforced)
                    </h3>

                    {/* Action Selector Buttons */}
                    <div className="grid grid-cols-2 sm:grid-cols-4 gap-2">
                      <button
                        onClick={() => setActionType('approve')}
                        className={`p-2.5 rounded-lg border text-xs font-semibold transition-all ${
                          actionType === 'approve'
                            ? 'border-emerald-500 bg-emerald-500/10 text-emerald-600 ring-1 ring-emerald-500'
                            : 'border-border bg-card hover:bg-muted/40'
                        }`}
                      >
                        Approve
                      </button>
                      <button
                        onClick={() => setActionType('request_info')}
                        className={`p-2.5 rounded-lg border text-xs font-semibold transition-all ${
                          actionType === 'request_info'
                            ? 'border-amber-500 bg-amber-500/10 text-amber-600 ring-1 ring-amber-500'
                            : 'border-border bg-card hover:bg-muted/40'
                        }`}
                      >
                        Request Info
                      </button>
                      <button
                        onClick={() => setActionType('reject')}
                        className={`p-2.5 rounded-lg border text-xs font-semibold transition-all ${
                          actionType === 'reject'
                            ? 'border-rose-500 bg-rose-500/10 text-rose-600 ring-1 ring-rose-500'
                            : 'border-border bg-card hover:bg-muted/40'
                        }`}
                      >
                        Reject
                      </button>
                      <button
                        onClick={() => setActionType('suspend')}
                        className={`p-2.5 rounded-lg border text-xs font-semibold transition-all ${
                          actionType === 'suspend'
                            ? 'border-destructive bg-destructive/10 text-destructive ring-1 ring-destructive'
                            : 'border-border bg-card hover:bg-muted/40'
                        }`}
                      >
                        Suspend
                      </button>
                    </div>

                    {/* Action Input Form */}
                    {actionType && (
                      <div className="space-y-3 pt-2">
                        <div>
                          <label className="text-xs font-medium text-foreground block mb-1">
                            Mandatory Decision Reason <span className="text-destructive">*</span>
                          </label>
                          <textarea
                            rows={3}
                            placeholder={`Enter statutory or policy justification for '${actionType.toUpperCase()}'...`}
                            value={actionReason}
                            onChange={(e) => setActionReason(e.target.value)}
                            className="w-full text-xs rounded-lg border border-border bg-background p-2.5 focus:outline-none focus:ring-1 focus:ring-primary"
                          />
                          {!actionReason.trim() && (
                            <p className="text-[11px] text-destructive mt-1">
                              A non-empty reason is strictly required before submission.
                            </p>
                          )}
                        </div>

                        <div>
                          <label className="text-xs font-medium text-muted-foreground block mb-1">
                            Internal Admin Notes (Optional)
                          </label>
                          <input
                            type="text"
                            placeholder="Optional operational or review notes..."
                            value={actionNotes}
                            onChange={(e) => setActionNotes(e.target.value)}
                            className="w-full text-xs rounded-lg border border-border bg-background p-2 focus:outline-none focus:ring-1 focus:ring-primary"
                          />
                        </div>

                        <div className="flex justify-end gap-2 pt-2">
                          <Button
                            variant="ghost"
                            size="sm"
                            onClick={() => {
                              setActionType(null);
                              setActionReason('');
                            }}
                          >
                            Cancel
                          </Button>
                          <Button
                            variant="primary"
                            size="sm"
                            onClick={handleActionSubmit}
                            disabled={actionSubmitting || !actionReason.trim()}
                            className="text-xs"
                          >
                            {actionSubmitting ? 'Recording...' : `Confirm ${actionType.toUpperCase()}`}
                          </Button>
                        </div>
                      </div>
                    )}
                  </div>
                </>
              )}
            </div>
          </div>
        </div>
      )}
    </div>
  );
}
