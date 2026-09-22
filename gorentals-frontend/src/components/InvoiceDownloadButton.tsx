'use client';

import React, { useState } from 'react';
import { Download, Loader2 } from 'lucide-react';
import toast from 'react-hot-toast';

export interface InvoiceDownloadButtonProps {
  /**
   * Booking data adhering to InvoiceBookingData or full Supabase Booking interface
   */
  booking?: any;
  /**
   * Directly provided booking ID
   */
  bookingId?: string;
  /**
   * Whether button is disabled
   */
  disabled?: boolean;
  /**
   * Custom CSS classes to override default button styling
   */
  className?: string;
  /**
   * Primary button label
   */
  buttonText?: string;
  /**
   * Label displayed while generating PDF
   */
  loadingText?: string;
  /**
   * Accessible label for screen readers
   */
  ariaLabel?: string;
  /**
   * Optional callback triggered on successful PDF download
   */
  onSuccess?: () => void;
  /**
   * Optional callback triggered if PDF generation fails
   */
  onError?: (err: Error) => void;
}

export function InvoiceDownloadButton({
  booking,
  bookingId,
  disabled = false,
  className,
  buttonText = 'Download Invoice',
  loadingText = 'Generating PDF...',
  ariaLabel = 'Download rental invoice as PDF',
  onSuccess,
  onError,
}: InvoiceDownloadButtonProps) {
  const [loading, setLoading] = useState(false);
  const [error, setError] = useState<string | null>(null);

  const targetId = bookingId || booking?.id;

  const handleDownload = async (e?: React.MouseEvent<HTMLButtonElement>) => {
    if (e) {
      e.preventDefault();
      e.stopPropagation();
    }

    if (loading || disabled) {
      return;
    }

    if (!targetId) {
      const msg = 'Booking ID is required to download invoice.';
      setError(msg);
      toast.error(msg);
      onError?.(new Error(msg));
      return;
    }

    setLoading(true);
    setError(null);

    try {
      const endpoint = `/api/invoices/${targetId}/pdf`;
      const url =
        typeof window !== 'undefined' &&
        window.location?.origin &&
        !window.location.origin.includes('null') &&
        !window.location.origin.includes('blank')
          ? `${window.location.origin}${endpoint}`
          : endpoint;

      let headers: Record<string, string> = {};
      try {
        const { supabase } = await import('@/lib/supabase');
        const { data: { session } } = await supabase.auth.getSession();
        if (session?.access_token) {
          headers = { Authorization: `Bearer ${session.access_token}` };
        }
      } catch {
        // Fall back to cookie authentication
      }

      const res = await fetch(url, { headers });
      if (!res.ok) {
        const body = await res.json().catch(() => ({}));
        throw new Error(body.error || `Server returned ${res.status}`);
      }

      const blob = await res.blob();

      // Byte-size guard: reject anything suspiciously small (blank/corrupt)
      if (blob.size < 1000) {
        throw new Error('Generated PDF appears empty or corrupted. Please contact support.');
      }

      const blobUrl = URL.createObjectURL(blob);
      const link = document.createElement('a');
      link.href = blobUrl;
      link.download = `GoRentls_Invoice_${targetId}.pdf`;
      document.body.appendChild(link);
      link.click();
      document.body.removeChild(link);
      setTimeout(() => URL.revokeObjectURL(blobUrl), 10000);

      toast.success('Invoice downloaded successfully!');
      onSuccess?.();
    } catch (err: any) {
      console.error('[InvoiceDownloadButton] Download failed:', err);
      const errorMessage = err?.message || 'Could not download invoice. Please try again.';
      setError(errorMessage);
      toast.error(errorMessage);
      onError?.(err instanceof Error ? err : new Error(errorMessage));
    } finally {
      setLoading(false);
    }
  };

  const defaultClasses =
    'inline-flex items-center justify-center gap-2 px-6 py-4 bg-[#0f172a] hover:bg-[#1e293b] active:scale-[0.98] text-white font-bold rounded-2xl transition-all shadow-lg shadow-slate-200 dark:shadow-none disabled:opacity-60 disabled:cursor-not-allowed cursor-pointer group text-sm';

  return (
    <div className="inline-flex flex-col items-stretch w-full">
      <button
        type="button"
        onClick={handleDownload}
        disabled={disabled || loading || !targetId}
        className={className || defaultClasses}
        aria-label={ariaLabel}
        aria-busy={loading}
      >
        {loading ? (
          <>
            <Loader2 className="w-5 h-5 animate-spin" aria-hidden="true" />
            <span>{loadingText}</span>
          </>
        ) : (
          <>
            <Download className="w-5 h-5 group-hover:-translate-y-0.5 transition-transform" aria-hidden="true" />
            <span>{buttonText}</span>
          </>
        )}
      </button>
      {error && (
        <span className="text-xs text-red-500 font-medium mt-1 text-center" role="alert">
          {error}
        </span>
      )}
    </div>
  );
}

export default InvoiceDownloadButton;
