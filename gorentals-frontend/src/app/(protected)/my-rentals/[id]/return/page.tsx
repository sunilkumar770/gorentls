"use client";

import { useState, useEffect } from "react";
import { useRouter, useParams } from "next/navigation";
import { getBooking } from "@/services/bookings";
import type { Booking } from "@/types";
import { PhotoEvidenceUploader } from "@/components/return/PhotoEvidenceUploader";
import { ArrowLeft, CheckCircle2, AlertCircle, Loader2 } from "lucide-react";
import { supabase } from "@/lib/supabase";
import { cn } from "@/lib/utils";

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
      } catch (err) {
        console.error("[ReturnProcessPage] Error loading booking:", err);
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
      // 1. Insert return log
      const { error: logError } = await supabase.from("handover_logs").insert({
        booking_id: booking.id,
        log_type: "RETURN",
        logged_by: booking.renter.id,
        item_condition: condition,
        evidence_images: photos,
        notes: notes,
      });

      if (logError) throw logError;

      // 2. Update booking status to RETURNED
      const { error: bookingError } = await supabase
        .from("bookings")
        .update({
          status: "RETURNED",
          returned_at: new Date().toISOString(),
        })
        .eq("id", booking.id);

      if (bookingError) throw bookingError;

      // 3. Increment Trust Score or trigger notifications inside Supabase database
      setStep(3); // Show Success Screen
    } catch (err) {
      console.error("[ReturnProcessPage] Failed to process return:", err);
      alert("Failed to submit return records. Please try again.");
    } finally {
      setIsSubmitting(false);
    }
  };

  if (isLoading) {
    return (
      <div className="flex h-screen flex-col items-center justify-center bg-[#fff8f6]">
        <Loader2 className="h-8 w-8 animate-spin text-[#9d4300]" />
        <span className="mt-4 text-sm font-semibold text-[#251913]/60">Loading return wizard...</span>
      </div>
    );
  }

  if (!booking) {
    return (
      <div className="flex h-screen flex-col items-center justify-center bg-[#fff8f6] p-6 text-center">
        <AlertCircle className="h-12 w-12 text-[#9d4300] mb-4" />
        <h1 className="text-lg font-bold text-[#251913]">Booking not found</h1>
        <p className="text-sm text-[#251913]/60 mt-1 max-w-xs">We couldn't retrieve the rental details for this return.</p>
        <button
          onClick={() => router.back()}
          className="mt-6 px-6 py-2.5 bg-[#9d4300] text-white rounded-full text-sm font-bold shadow-sm"
        >
          Go Back
        </button>
      </div>
    );
  }

  return (
    <div className="min-h-screen bg-[#fff8f6] font-sans antialiased text-[#251913] pb-10">
      {/* Header */}
      <header className="bg-white/80 backdrop-blur-md px-4 py-4 sticky top-0 z-10 flex items-center gap-3 shadow-[0px_12px_32px_rgba(37,25,19,0.02)]">
        <button onClick={() => router.back()} className="p-1 rounded-full hover:bg-black/5">
          <ArrowLeft className="h-6 w-6" />
        </button>
        <div>
          <h1 className="text-base font-bold">Process Return</h1>
          <p className="text-[11px] text-[#251913]/50 font-bold uppercase tracking-wider">
            Step {step} of 3
          </p>
        </div>
      </header>

      <main className="max-w-md mx-auto px-4 mt-6">
        {/* Booking Card summary */}
        <div className="bg-white rounded-2xl p-4 shadow-[0px_12px_32px_rgba(37,25,19,0.03)] mb-6">
          <h2 className="text-sm font-bold text-[#251913]/60 uppercase tracking-widest mb-1.5">
            Active Rental
          </h2>
          <p className="text-base font-extrabold leading-tight">{booking.listing.title}</p>
          <div className="flex gap-4 mt-3 text-xs text-[#251913]/60 font-semibold">
            <div>
              <span className="block text-[10px] text-[#251913]/40 font-bold uppercase">Pickup</span>
              {booking.startDate}
            </div>
            <div>
              <span className="block text-[10px] text-[#251913]/40 font-bold uppercase">Return</span>
              {booking.endDate}
            </div>
          </div>
        </div>

        {/* Step 1: Upload Photos */}
        {step === 1 && (
          <div className="space-y-4">
            <div className="mb-2">
              <h3 className="text-lg font-bold">Upload condition photos</h3>
              <p className="text-xs text-[#251913]/60 mt-1">
                Provide up to 4 photos showing the item's current state from multiple angles.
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
              <p className="text-xs text-[#251913]/60 mt-1">
                Briefly specify item condition and any notes before closing out the rental.
              </p>
            </div>

            {/* Condition selector */}
            <div className="space-y-2">
              <label className="text-xs font-bold uppercase text-[#251913]/50 tracking-wider">
                Overall Condition
              </label>
              <div className="grid grid-cols-4 gap-2">
                {["EXCELLENT", "GOOD", "FAIR", "POOR"].map((cond) => (
                  <button
                    key={cond}
                    type="button"
                    onClick={() => setCondition(cond)}
                    className={cn(
                      "py-2.5 text-xs font-bold rounded-xl border-0 transition-all",
                      condition === cond
                        ? "bg-[#9d4300] text-white shadow-sm"
                        : "bg-white text-[#251913] hover:bg-black/5"
                    )}
                  >
                    {cond}
                  </button>
                ))}
              </div>
            </div>

            {/* Notes */}
            <div className="space-y-2">
              <label className="text-xs font-bold uppercase text-[#251913]/50 tracking-wider">
                Condition Notes & Remarks
              </label>
              <textarea
                value={notes}
                onChange={(e) => setNotes(e.target.value)}
                placeholder="Mention any new scratches, wear, fuel status, or accessory counts..."
                rows={4}
                className="w-full bg-white rounded-2xl p-4 text-sm font-medium border-0 outline-none placeholder-[#251913]/40 shadow-sm"
              />
            </div>

            {/* Submitting Actions */}
            <div className="space-y-2 pt-2">
              <button
                type="button"
                onClick={handleSubmitReturn}
                disabled={isSubmitting}
                className="w-full py-4 bg-[#9d4300] text-white rounded-2xl font-bold shadow-md shadow-[#9d4300]/10 hover:scale-[1.02] active:scale-95 transition-all flex items-center justify-center gap-2"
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
                className="w-full py-3 bg-[#251913]/5 text-[#251913] rounded-2xl font-bold hover:bg-[#251913]/10 transition-colors"
              >
                Back to Photos
              </button>
            </div>
          </div>
        )}

        {/* Step 3: Success Screen */}
        {step === 3 && (
          <div className="text-center py-10 space-y-4">
            <div className="inline-flex p-4 bg-emerald-50 rounded-full text-emerald-600 mb-2">
              <CheckCircle2 className="h-16 w-16" />
            </div>
            <h3 className="text-xl font-extrabold">Return Submitted Successfully</h3>
            <p className="text-sm text-[#251913]/60 max-w-xs mx-auto leading-relaxed">
              We have notified the owner to confirm inspection. Once verified, your security deposit will be processed.
            </p>

            <div className="pt-6">
              <button
                onClick={() => router.push("/dashboard")}
                className="px-8 py-3.5 bg-[#9d4300] text-white rounded-2xl font-bold hover:scale-[1.02] active:scale-95 transition-all shadow-md"
              >
                Return to Dashboard
              </button>
            </div>
          </div>
        )}
      </main>
    </div>
  );
}
