// src/app/(protected)/admin/components/AdminConfirmModal.tsx
'use client';

import React, { useState, useEffect } from 'react';
import { AlertTriangle, X } from 'lucide-react';

export interface AdminConfirmModalProps {
  open: boolean;
  title: string;
  description: string;
  confirmLabel?: string;
  cancelLabel?: string;
  variant?: 'danger' | 'warning' | 'primary';
  requireReason?: boolean;
  reasonLabel?: string;
  reasonPlaceholder?: string;
  minReasonLength?: number;
  loading?: boolean;
  onConfirm: (reason?: string) => void | Promise<void>;
  onClose: () => void;
}

export default function AdminConfirmModal({
  open,
  title,
  description,
  confirmLabel = 'Confirm',
  cancelLabel = 'Cancel',
  variant = 'danger',
  requireReason = false,
  reasonLabel = 'Reason',
  reasonPlaceholder = 'Enter reason for audit log...',
  minReasonLength = 3,
  loading = false,
  onConfirm,
  onClose,
}: AdminConfirmModalProps) {
  const [reason, setReason] = useState('');

  useEffect(() => {
    if (!open) setReason('');
  }, [open]);

  if (!open) return null;

  const trimmedReason = reason.trim();
  const isReasonInvalid = requireReason && trimmedReason.length < minReasonLength;

  const confirmBtnClasses =
    variant === 'danger'
      ? 'bg-red-600 hover:bg-red-700 text-white'
      : variant === 'warning'
      ? 'bg-amber-600 hover:bg-amber-700 text-white'
      : 'bg-[#f97316] hover:bg-[#ea6b0e] text-white';

  const handleSubmit = async (e: React.FormEvent) => {
    e.preventDefault();
    if (isReasonInvalid || loading) return;
    await onConfirm(requireReason ? trimmedReason : undefined);
  };

  return (
    <div
      className="fixed inset-0 z-50 bg-black/50 backdrop-blur-xs flex items-center justify-center p-4"
      role="dialog"
      aria-modal="true"
      aria-labelledby="admin-confirm-modal-title"
    >
      <form
        onSubmit={handleSubmit}
        className="bg-white rounded-2xl p-6 w-full max-w-md shadow-xl border border-[#251913]/10 space-y-4"
      >
        <div className="flex items-start justify-between gap-3">
          <div className="flex items-center gap-2.5">
            <div
              className={`p-2 rounded-xl ${
                variant === 'danger'
                  ? 'bg-red-50 text-red-600'
                  : variant === 'warning'
                  ? 'bg-amber-50 text-amber-600'
                  : 'bg-orange-50 text-[#f97316]'
              }`}
            >
              <AlertTriangle className="w-5 h-5" />
            </div>
            <h3 id="admin-confirm-modal-title" className="text-base font-bold text-[#251913]">
              {title}
            </h3>
          </div>
          <button
            type="button"
            onClick={onClose}
            disabled={loading}
            aria-label="Close confirmation modal"
            className="text-[#8c7164] hover:text-[#251913] p-1 rounded-lg"
          >
            <X className="w-4 h-4" />
          </button>
        </div>

        <p className="text-sm text-[#5c473d] leading-relaxed">{description}</p>

        {requireReason && (
          <div className="space-y-1.5">
            <label htmlFor="admin-confirm-reason" className="text-xs font-semibold text-[#251913] block">
              {reasonLabel} <span className="text-red-500">*</span>
            </label>
            <textarea
              id="admin-confirm-reason"
              rows={3}
              required
              minLength={minReasonLength}
              value={reason}
              onChange={(e) => setReason(e.target.value)}
              placeholder={reasonPlaceholder}
              className="w-full rounded-xl border border-[#251913]/15 px-3 py-2 text-sm text-[#251913] focus:outline-none focus:ring-2 focus:ring-[#f97316]/30"
            />
          </div>
        )}

        <div className="flex justify-end gap-2 pt-1">
          <button
            type="button"
            onClick={onClose}
            disabled={loading}
            className="px-4 py-2 text-xs font-semibold rounded-xl border border-[#251913]/15 text-[#251913] hover:bg-[#251913]/5 disabled:opacity-50"
          >
            {cancelLabel}
          </button>
          <button
            type="submit"
            disabled={loading || isReasonInvalid}
            className={`px-4 py-2 text-xs font-semibold rounded-xl transition-colors disabled:opacity-50 ${confirmBtnClasses}`}
          >
            {loading ? 'Processing...' : confirmLabel}
          </button>
        </div>
      </form>
    </div>
  );
}
