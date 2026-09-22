'use client';

import React, { useState } from 'react';
import { Download, Loader2 } from 'lucide-react';
import { downloadRenterInvoice, type InvoiceBookingData } from '../utils/downloadInvoice';
import toast from 'react-hot-toast';

export interface InvoiceDownloadButtonProps {
  /**
   * Booking data adhering to InvoiceBookingData or full Supabase Booking interface
   */
  booking: InvoiceBookingData | any;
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

  const handleDownload = async (e: React.MouseEvent<HTMLButtonElement>) => {
    e.preventDefault();
    e.stopPropagation();

    if (loading || disabled || !booking) {
      return;
    }

    setLoading(true);
    setError(null);

    try {
      await downloadRenterInvoice(booking);
      if (typeof toast?.success === 'function') {
        toast.success('Invoice downloaded successfully!');
      }
      onSuccess?.();
    } catch (err: any) {
      // If client-side rasterization fails, attempt deterministic server-side PDF route fallback
      if (booking?.id) {
        try {
          const origin = typeof window !== 'undefined' && window.location?.origin ? window.location.origin : '';
          const url = origin ? `${origin}/api/invoices/${booking.id}/pdf` : `/api/invoices/${booking.id}/pdf`;
          const res = await fetch(url);
          if (res.ok) {
            const blob = await res.blob();
            if (blob.size >= 3000) {
              const blobUrl = URL.createObjectURL(blob);
              const link = document.createElement('a');
              link.href = blobUrl;
              link.download = `GoRentls_Invoice_${booking.id}.pdf`;
              document.body.appendChild(link);
              link.click();
              document.body.removeChild(link);
              setTimeout(() => URL.revokeObjectURL(blobUrl), 10000);
              if (typeof toast?.success === 'function') {
                toast.success('Invoice downloaded successfully!');
              }
              onSuccess?.();
              return;
            }
          }
        } catch (fallbackErr) {
          console.warn('[InvoiceDownloadButton] Server fallback unavailable:', fallbackErr);
        }
      }

      const errorMessage = err?.message || 'Could not generate invoice. Please try again.';
      console.error('[InvoiceDownloadButton] Error:', err);
      setError(errorMessage);
      if (typeof toast?.error === 'function') {
        toast.error(errorMessage);
      }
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
        disabled={disabled || loading || !booking}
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
