"use client";

import { useState, useEffect } from "react";
import { useRouter, useParams } from "next/navigation";
import { getBooking } from "@/services/bookings";
import type { Booking } from "@/types";
import { PhotoEvidenceUploader } from "@/components/return/PhotoEvidenceUploader";
import { ArrowLeft, CheckCircle2, AlertTriangle, Loader2 } from "lucide-react";
import { supabase } from "@/lib/supabase";
import { cn } from "@/lib/utils";
import { openDisputeAction } from "@/app/actions/escrow";
import { toast } from "react-hot-toast";
import { invalidateSwrCache } from "@/lib/swrCache";

export default function DisputeSubmissionPage() {
  const router = useRouter();
  const params = useParams();
  const id = params?.id as string;

  const [booking, setBooking] = useState<Booking | null>(null);
  const [isLoading, setIsLoading] = useState(true);
  const [reason, setReason] = useState("ITEM_DAMAGED");
  const [description, setDescription] = useState("");
  const [photos, setPhotos] = useState<string[]>([]);
  const [isSubmitting, setIsSubmitting] = useState(false);
  const [isSuccess, setIsSuccess] = useState(false);

  useEffect(() => {
    async function loadBooking() {
      try {
        const data = await getBooking(id);
        setBooking(data);
        setIsLoading(false);
      } catch (err) {
        console.error("[DisputeSubmissionPage] Error loading booking:", err);
        setIsLoading(false);
      }
    }
    if (id) loadBooking();
  }, [id]);

  const handlePhotoUploadComplete = (urls: string[]) => {
    setPhotos(urls);
  };

  const handleSubmitDispute = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!booking) return;

    if (!description.trim()) {
      toast.error("Please describe the dispute reason");
      document.getElementById("dispute-description")?.scrollIntoView({ behavior: "smooth", block: "center" });
      return;
    }

    setIsSubmitting(true);

    try {
      await openDisputeAction({
        bookingId: booking.id,
        openedByRole: 'RENTER',
        reasonCode: reason,
        description: description.trim(),
        evidenceUrls: photos,
      });

      invalidateSwrCache("renter-bookings:");
      toast.success("Dispute raised successfully");
      setIsSuccess(true);
    } catch (err: any) {
      console.error("[DisputeSubmissionPage] Failed to raise dispute:", err);
      toast.error(err.message || "Failed to submit dispute claim. Please try again.");
    } finally {
      setIsSubmitting(false);
    }
  };

  if (isLoading) {
    return (
      <div className="flex h-screen flex-col items-center justify-center bg-background">
        <Loader2 className="h-8 w-8 animate-spin text-brand-600 dark:text-brand-400" />
        <span className="mt-4 text-sm font-semibold text-text-secondary">Loading claim details...</span>
      </div>
    );
  }

  if (!booking) {
    return (
      <div className="flex h-screen flex-col items-center justify-center bg-background p-6 text-center">
        <AlertTriangle className="h-12 w-12 text-brand-600 dark:text-brand-400 mb-4" />
        <h1 className="text-lg font-bold text-text-primary">Booking not found</h1>
        <p className="text-sm text-text-secondary mt-1 max-w-xs">We couldn't retrieve the rental details to raise a dispute.</p>
        <button
          onClick={() => router.back()}
          className="mt-6 px-6 py-2.5 bg-brand-600 hover:bg-brand-700 text-white rounded-full text-sm font-bold shadow-sm"
        >
          Go Back
        </button>
      </div>
    );
  }

  if (isSuccess) {
    return (
      <div className="min-h-screen bg-background flex flex-col items-center justify-center p-6 text-center font-sans antialiased">
        <div className="inline-flex p-4 bg-emerald-50 dark:bg-emerald-950/20 rounded-full text-emerald-600 dark:text-emerald-400 mb-4">
          <CheckCircle2 className="h-16 w-16" />
        </div>
        <h3 className="text-xl font-extrabold text-text-primary">Dispute Raised Successfully</h3>
        <p className="text-sm text-text-secondary max-w-xs mx-auto leading-relaxed mt-2">
          Your dispute has been logged. Our trust and safety team will review the photos and description and contact both parties.
        </p>

        <div className="pt-8">
          <button
            onClick={() => router.push("/my-rentals")}
            className="px-8 py-3.5 bg-brand-600 hover:bg-brand-700 text-white rounded-2xl font-bold hover:scale-[1.02] active:scale-95 transition-all shadow-md shadow-brand-600/10"
          >
            Return to My Rentals
          </button>
        </div>
      </div>
    );
  }

  return (
    <div className="min-h-screen bg-background font-sans antialiased text-text-primary pb-10">
      {/* Desktop Header (Mobile uses MobileTopBar from protected layout) */}
      <div className="hidden md:flex bg-surface-base/80 border-b border-border-subtle backdrop-blur-md px-6 py-4 items-center gap-3 shadow-sm">
        <button onClick={() => router.back()} className="p-2 rounded-full hover:bg-surface-subtle cursor-pointer min-h-[44px] min-w-[44px] flex items-center justify-center">
          <ArrowLeft className="h-5 w-5" />
        </button>
        <div>
          <h1 className="text-base font-bold">Raise Rental Dispute</h1>
          <p className="text-[11px] text-amber-700 dark:text-amber-500 font-bold uppercase tracking-wider">
            Trust & Safety Protection
          </p>
        </div>
      </div>

      <div className="max-w-md mx-auto px-4 mt-6">
        {/* Mobile Trust Banner */}
        <div className="md:hidden p-3.5 mb-4 rounded-2xl bg-amber-500/10 border border-amber-500/20 flex items-center gap-2.5 text-xs text-amber-800 dark:text-amber-200">
          <AlertTriangle className="w-4 h-4 shrink-0 text-amber-600 dark:text-amber-400" />
          <span>Trust &amp; Safety: All disputes are escalated to human mediation within 24h.</span>
        </div>

        <form onSubmit={handleSubmitDispute} noValidate className="space-y-6">
          {/* Booking Summary */}
          <div className="bg-surface-base border border-border-subtle rounded-2xl p-4 shadow-sm">
            <h2 className="text-xs font-bold text-text-tertiary uppercase tracking-wider mb-1">
              Disputed Rental
            </h2>
            <p className="text-base font-extrabold leading-tight">{booking.listing.title}</p>
            <div className="flex justify-between items-center mt-3 text-xs font-bold text-text-secondary">
              <span>Rental ID: #{booking.id.slice(0, 8)}</span>
              <span className="text-brand-600 dark:text-brand-400">Total Paid: ₹{booking.totalAmount}</span>
            </div>
          </div>

          {/* Reason selector */}
          <div className="space-y-2">
            <label className="text-xs font-bold uppercase text-text-secondary tracking-wider">
              Dispute Category
            </label>
            <div className="grid grid-cols-2 gap-2">
              {[
                { value: "ITEM_DAMAGED", label: "Item Damaged" },
                { value: "LATE_RETURN", label: "Late Return" },
                { value: "NOT_AS_DESCRIBED", label: "Not as Described" },
                { value: "INCORRECT_CHARGES", label: "Incorrect Charges" },
                { value: "ACCIDENT_DISPUTE", label: "Accident Claim" },
                { value: "OTHER", label: "Other Issues" },
              ].map((item) => (
                <button
                  key={item.value}
                  type="button"
                  onClick={() => setReason(item.value)}
                  className={cn(
                    "py-3 text-xs font-bold rounded-xl border border-border-subtle transition-all text-center",
                    reason === item.value
                      ? "bg-brand-600 text-text-inverse border-transparent shadow-sm"
                      : "bg-surface-base text-text-primary hover:bg-surface-subtle"
                  )}
                >
                  {item.label}
                </button>
              ))}
            </div>
          </div>

          {/* Description */}
          <div className="space-y-2">
            <label className="text-xs font-bold uppercase text-text-secondary tracking-wider">
              Explain the issue
            </label>
            <textarea
              id="dispute-description"
              required
              value={description}
              onChange={(e) => setDescription(e.target.value)}
              placeholder="Describe the issue in detail. If there is damage, specify exactly where and how it happened..."
              rows={5}
              className="w-full bg-surface-base text-text-primary rounded-2xl p-4 text-sm font-medium border border-border-subtle focus:border-brand-500 focus:ring-1 focus:ring-brand-500 outline-none placeholder-text-muted shadow-sm"
            />
          </div>

          {/* Photo Evidence */}
          <div className="space-y-2">
            <label className="text-xs font-bold uppercase text-text-secondary tracking-wider block">
              Evidence photos
            </label>
            <span className="text-[11px] text-text-muted block -mt-1 mb-2">
              Highly recommended: upload photos showing damage, late returns, or other proof.
            </span>
            <PhotoEvidenceUploader
              bookingId={booking.id}
              type="handover" // reuse handover/return path
              onUploadComplete={handlePhotoUploadComplete}
            />
          </div>

          {/* Submit */}
          <div className="pt-2">
            <button
              type="submit"
              disabled={isSubmitting}
              className="w-full py-4 bg-brand-600 hover:bg-brand-700 text-text-inverse rounded-2xl font-bold shadow-md shadow-brand-600/10 hover:scale-[1.02] active:scale-95 transition-all flex items-center justify-center gap-2 disabled:opacity-50 disabled:scale-100"
            >
              {isSubmitting ? (
                <>
                  <Loader2 className="h-4 w-4 animate-spin" />
                  <span>Submitting dispute claim...</span>
                </>
              ) : (
                <span>Submit Dispute Case</span>
              )}
            </button>
          </div>
        </form>
      </div>
    </div>
  );
}
