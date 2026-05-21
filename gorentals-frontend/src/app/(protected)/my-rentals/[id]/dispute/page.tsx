"use client";

import { useState, useEffect } from "react";
import { useRouter, useParams } from "next/navigation";
import { getBooking } from "@/services/bookings";
import type { Booking } from "@/types";
import { PhotoEvidenceUploader } from "@/components/return/PhotoEvidenceUploader";
import { ArrowLeft, CheckCircle2, AlertTriangle, Loader2 } from "lucide-react";
import { supabase } from "@/lib/supabase";
import { cn } from "@/lib/utils";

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
    if (!booking || !description.trim()) return;
    setIsSubmitting(true);

    try {
      const { data: { user } } = await supabase.auth.getUser();
      if (!user) throw new Error("Not authenticated");

      // 1. Insert dispute claim
      const { error: disputeError } = await supabase.from("disputes").insert({
        booking_id: booking.id,
        raised_by: user.id,
        reason: reason,
        description: description.trim(),
        evidence_urls: photos,
        status: "OPEN",
      });

      if (disputeError) throw disputeError;

      // 2. Update booking status to DISPUTED
      const { error: bookingError } = await supabase
        .from("bookings")
        .update({ status: "DISPUTED" })
        .eq("id", booking.id);

      if (bookingError) throw bookingError;

      setIsSuccess(true);
    } catch (err) {
      console.error("[DisputeSubmissionPage] Failed to raise dispute:", err);
      alert("Failed to submit dispute claim. Please try again.");
    } finally {
      setIsSubmitting(false);
    }
  };

  if (isLoading) {
    return (
      <div className="flex h-screen flex-col items-center justify-center bg-[#fff8f6]">
        <Loader2 className="h-8 w-8 animate-spin text-[#9d4300]" />
        <span className="mt-4 text-sm font-semibold text-[#251913]/60">Loading claim details...</span>
      </div>
    );
  }

  if (!booking) {
    return (
      <div className="flex h-screen flex-col items-center justify-center bg-[#fff8f6] p-6 text-center">
        <AlertTriangle className="h-12 w-12 text-[#9d4300] mb-4" />
        <h1 className="text-lg font-bold text-[#251913]">Booking not found</h1>
        <p className="text-sm text-[#251913]/60 mt-1 max-w-xs">We couldn't retrieve the rental details to raise a dispute.</p>
        <button
          onClick={() => router.back()}
          className="mt-6 px-6 py-2.5 bg-[#9d4300] text-white rounded-full text-sm font-bold shadow-sm"
        >
          Go Back
        </button>
      </div>
    );
  }

  if (isSuccess) {
    return (
      <div className="min-h-screen bg-[#fff8f6] flex flex-col items-center justify-center p-6 text-center font-sans antialiased">
        <div className="inline-flex p-4 bg-emerald-50 rounded-full text-emerald-600 mb-4">
          <CheckCircle2 className="h-16 w-16" />
        </div>
        <h3 className="text-xl font-extrabold text-[#251913]">Dispute Raised Successfully</h3>
        <p className="text-sm text-[#251913]/60 max-w-xs mx-auto leading-relaxed mt-2">
          Your dispute has been logged. Our trust and safety team will review the photos and description and contact both parties.
        </p>

        <div className="pt-8">
          <button
            onClick={() => router.push("/dashboard")}
            className="px-8 py-3.5 bg-[#9d4300] text-white rounded-2xl font-bold hover:scale-[1.02] active:scale-95 transition-all shadow-md"
          >
            Return to Dashboard
          </button>
        </div>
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
          <h1 className="text-base font-bold">Raise Rental Dispute</h1>
          <p className="text-[11px] text-amber-700 font-bold uppercase tracking-wider">
            Trust & Safety Protection
          </p>
        </div>
      </header>

      <main className="max-w-md mx-auto px-4 mt-6">
        <form onSubmit={handleSubmitDispute} className="space-y-6">
          {/* Booking Summary */}
          <div className="bg-white rounded-2xl p-4 shadow-[0px_12px_32px_rgba(37,25,19,0.03)]">
            <h2 className="text-xs font-bold text-[#251913]/40 uppercase tracking-wider mb-1">
              Disputed Rental
            </h2>
            <p className="text-base font-extrabold leading-tight">{booking.listing.title}</p>
            <div className="flex justify-between items-center mt-3 text-xs font-bold text-[#251913]/60">
              <span>Rental ID: #{booking.id.slice(0, 8)}</span>
              <span className="text-[#9d4300]">Total Paid: ₹{booking.totalAmount}</span>
            </div>
          </div>

          {/* Reason selector */}
          <div className="space-y-2">
            <label className="text-xs font-bold uppercase text-[#251913]/50 tracking-wider">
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
                    "py-3 text-xs font-bold rounded-xl border-0 transition-all text-center",
                    reason === item.value
                      ? "bg-[#9d4300] text-white shadow-sm"
                      : "bg-white text-[#251913] hover:bg-black/5"
                  )}
                >
                  {item.label}
                </button>
              ))}
            </div>
          </div>

          {/* Description */}
          <div className="space-y-2">
            <label className="text-xs font-bold uppercase text-[#251913]/50 tracking-wider">
              Explain the issue
            </label>
            <textarea
              required
              value={description}
              onChange={(e) => setDescription(e.target.value)}
              placeholder="Describe the issue in detail. If there is damage, specify exactly where and how it happened..."
              rows={5}
              className="w-full bg-white rounded-2xl p-4 text-sm font-medium border-0 outline-none placeholder-[#251913]/40 shadow-sm"
            />
          </div>

          {/* Photo Evidence */}
          <div className="space-y-2">
            <label className="text-xs font-bold uppercase text-[#251913]/50 tracking-wider block">
              Evidence photos
            </label>
            <span className="text-[11px] text-[#251913]/60 block -mt-1 mb-2">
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
              disabled={isSubmitting || !description.trim()}
              className="w-full py-4 bg-[#9d4300] text-white rounded-2xl font-bold shadow-md shadow-[#9d4300]/10 hover:scale-[1.02] active:scale-95 transition-all flex items-center justify-center gap-2 disabled:opacity-50 disabled:scale-100"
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
      </main>
    </div>
  );
}
