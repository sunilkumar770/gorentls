"use client";

import { useState, useEffect } from "react";
import { useRouter, useParams } from "next/navigation";
import { getBooking } from "@/services/bookings";
import type { Booking } from "@/types";
import { PhotoEvidenceUploader } from "@/components/return/PhotoEvidenceUploader";
import { ArrowLeft, CheckCircle2, AlertCircle, Loader2 } from "lucide-react";
import { cn } from "@/lib/utils";
import { renterReturnBookingAction } from "@/app/actions/bookings";
import { toast } from "react-hot-toast";
import { invalidateSwrCache } from "@/lib/swrCache";

export default function ReturnProcessPage() {
  const router = useRouter();
  const params = useParams();
  const id = params?.id as string;

  const [booking, setBooking] = useState<Booking | null>(null);
  const [isLoading, setIsLoading] = useState(true);
  const [step, setStep] = useState(1);
  const [photos, setPhotos] = useState<string[]>([]);
  const [condition, setCondition] = useState<string>("EXCELLENT");
  const [notes, setNotes] = useState("");
  const [isSubmitting, setIsSubmitting] = useState(false);

  useEffect(() => {
    async function loadBooking() {
      try {
        const data = await getBooking(id);
        setBooking(data);
        setIsLoading(false);
      } catch (err: any) {
        console.error("[ReturnProcessPage] Error loading booking:", err);
        toast.error(err?.message || "Failed to load booking details.");
        setIsLoading(false);
      }
    }
    if (id) loadBooking();
  }, [id]);

  const handlePhotoUploadComplete = (urls: string[]) => {
    setPhotos(urls);
    setStep(2); // move to step 2 automatically
  };

  const handleSubmitReturn = async () => {
    if (!booking) return;
    setIsSubmitting(true);

    try {
      const res = await renterReturnBookingAction({
        bookingId: booking.id,
        condition,
        photos,
        notes,
      });

      if (res && res.error) {
        toast.error(res.error);
        return;
      }

      invalidateSwrCache("renter-bookings:");
      setStep(3); // Show Success Screen
    } catch (err) {
      console.error("[ReturnProcessPage] Failed to process return:", err);
      toast.error("Failed to submit return records. Please try again.");
    } finally {
      setIsSubmitting(false);
    }
  };

  if (isLoading) {
    return (
      <div className="flex h-screen flex-col items-center justify-center bg-background">
        <Loader2 className="h-8 w-8 animate-spin text-brand-600 dark:text-brand-400" />
        <span className="mt-4 text-sm font-semibold text-text-secondary">Loading return wizard...</span>
      </div>
    );
  }

  if (!booking) {
    return (
      <div className="flex h-screen flex-col items-center justify-center bg-background p-6 text-center">
        <AlertCircle className="h-12 w-12 text-brand-600 dark:text-brand-400 mb-4" />
        <h1 className="text-lg font-bold text-text-primary">Booking not found</h1>
        <p className="text-sm text-text-secondary mt-1 max-w-xs">We couldn't retrieve the rental details for this return.</p>
        <button
          onClick={() => router.back()}
          className="mt-6 px-6 py-2.5 bg-brand-600 hover:bg-brand-700 text-white rounded-full text-sm font-bold shadow-sm"
        >
          Go Back
        </button>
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
          <h1 className="text-base font-bold">Process Return</h1>
          <p className="text-[11px] text-text-secondary font-bold uppercase tracking-wider">
            Step {step} of 3
          </p>
        </div>
      </div>

      <div className="max-w-md mx-auto px-4 mt-6">
        {/* Mobile Step Badge */}
        <div className="md:hidden flex items-center justify-between mb-4 px-1 text-xs font-bold text-text-secondary">
          <span className="text-brand-primary uppercase tracking-wider">Vehicle Return Inspection</span>
          <span className="px-2.5 py-0.5 rounded-full bg-brand-50 dark:bg-brand-950/40 text-brand-primary">
            Step {step} of 3
          </span>
        </div>
        {/* Booking Card summary */}
        <div className="bg-surface-base border border-border-subtle rounded-2xl p-4 shadow-sm mb-6">
          <h2 className="text-sm font-bold text-text-secondary uppercase tracking-widest mb-1.5">
            Active Rental
          </h2>
          <p className="text-base font-extrabold leading-tight">{booking.listing.title}</p>
          <div className="flex gap-4 mt-3 text-xs text-text-secondary font-semibold">
            <div>
              <span className="block text-[10px] text-text-tertiary font-bold uppercase">Pickup</span>
              {booking.startDate}
            </div>
            <div>
              <span className="block text-[10px] text-text-tertiary font-bold uppercase">Return</span>
              {booking.endDate}
            </div>
          </div>
        </div>

        {/* Step 1: Upload Photos */}
        {step === 1 && (
          <div className="space-y-4">
            <div className="mb-2">
              <h3 className="text-lg font-bold">Upload condition photos</h3>
              <p className="text-xs text-text-secondary mt-1">
                Provide up to 4 photos showing the vehicle's current state from multiple angles.
              </p>
            </div>

            <PhotoEvidenceUploader
              bookingId={booking.id}
              type="return"
              onUploadComplete={handlePhotoUploadComplete}
            />
          </div>
        )}

        {/* Step 2: Details & Confirm */}
        {step === 2 && (
          <div className="space-y-6">
            <div className="mb-2">
              <h3 className="text-lg font-bold">Return details</h3>
              <p className="text-xs text-text-secondary mt-1">
                Briefly specify item condition and any notes before closing out the rental.
              </p>
            </div>

            {/* Condition selector */}
            <div className="space-y-2">
              <label className="text-xs font-bold uppercase text-text-secondary tracking-wider">
                Overall Condition
              </label>
              <div className="grid grid-cols-4 gap-2">
                {["EXCELLENT", "GOOD", "FAIR", "POOR"].map((cond) => (
                  <button
                    key={cond}
                    type="button"
                    onClick={() => setCondition(cond)}
                    className={cn(
                      "py-2.5 text-xs font-bold rounded-xl border border-border-subtle transition-all",
                      condition === cond
                        ? "bg-brand-600 text-text-inverse border-transparent shadow-sm"
                        : "bg-surface-base text-text-primary hover:bg-surface-subtle"
                    )}
                  >
                    {cond}
                  </button>
                ))}
              </div>
            </div>

            {/* Notes */}
            <div className="space-y-2">
              <label className="text-xs font-bold uppercase text-text-secondary tracking-wider">
                Condition Notes & Remarks
              </label>
              <textarea
                value={notes}
                onChange={(e) => setNotes(e.target.value)}
                placeholder="Mention any new scratches, wear, fuel status, or accessory counts..."
                rows={4}
                className="w-full bg-surface-base text-text-primary rounded-2xl p-4 text-sm font-medium border border-border-subtle focus:border-brand-500 focus:ring-1 focus:ring-brand-500 outline-none placeholder-text-muted shadow-sm"
              />
            </div>

            {/* Submitting Actions */}
            <div className="space-y-2 pt-2">
              <button
                type="button"
                onClick={handleSubmitReturn}
                disabled={isSubmitting}
                className="w-full py-4 bg-brand-600 hover:bg-brand-700 text-text-inverse rounded-2xl font-bold shadow-md shadow-brand-600/10 hover:scale-[1.02] active:scale-95 transition-all flex items-center justify-center gap-2"
              >
                {isSubmitting ? (
                  <>
                    <Loader2 className="h-4 w-4 animate-spin" />
                    <span>Processing Handover...</span>
                  </>
                ) : (
                  <span>Submit Return & Complete</span>
                )}
              </button>

              <button
                type="button"
                onClick={() => setStep(1)}
                className="w-full py-3 bg-surface-subtle hover:bg-surface-hover text-text-primary rounded-2xl font-bold transition-colors"
              >
                Back to Photos
              </button>
            </div>
          </div>
        )}

        {/* Step 3: Success Screen */}
        {step === 3 && (
          <div className="text-center py-10 space-y-4">
            <div className="inline-flex p-4 bg-emerald-50 dark:bg-emerald-950/20 rounded-full text-emerald-600 dark:text-emerald-400 mb-2">
              <CheckCircle2 className="h-16 w-16" />
            </div>
            <h3 className="text-xl font-extrabold text-text-primary">Return Submitted Successfully</h3>
            <p className="text-sm text-text-secondary max-w-xs mx-auto leading-relaxed">
              We have notified the owner to confirm inspection. Once verified, your security deposit will be processed.
            </p>

            <div className="pt-6">
              <button
                onClick={() => router.push("/my-rentals")}
                className="px-8 py-3.5 bg-brand-600 hover:bg-brand-700 text-text-inverse rounded-2xl font-bold hover:scale-[1.02] active:scale-95 transition-all shadow-md shadow-brand-600/10"
              >
                Return to My Rentals
              </button>
            </div>
          </div>
        )}
      </div>
    </div>
  );
}
