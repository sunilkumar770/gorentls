"use client";

import Link from "next/link";
import React, { Suspense, useEffect, useState } from "react";
import { useSearchParams } from "next/navigation";
import { CheckCircle2, ArrowRight, LayoutDashboard, Tag, MapPin } from "lucide-react";
import { Button } from "@/components/ui/Button";
import { PageContainer } from "@/components/layout/PageContainer";
import { Typography } from "@/components/ui/Typography";
import { supabase } from "@/lib/supabase";

function SuccessContent() {
  const searchParams = useSearchParams();
  const id = searchParams.get("id");
  const [listing, setListing] = useState<any>(null);

  useEffect(() => {
    if (id) {
      supabase.from("listings").select("title, category, price_per_day, city, images").eq("id", id).maybeSingle().then(({ data }) => {
        if (data) setListing(data);
      });
    }
  }, [id]);

  return (
    <>
      <div className="flex justify-center mb-6">
        <div className="w-24 h-24 bg-status-success-bg rounded-full flex items-center justify-center animate-in zoom-in duration-500">
          <CheckCircle2 className="w-12 h-12 text-status-success-text" />
        </div>
      </div>
      
      <Typography variant="h1" className="text-3xl md:text-4xl font-black text-text-primary tracking-tight mb-4">
        Successfully published!
      </Typography>
      <Typography variant="body-lg" className="text-text-secondary mb-8">
        All the best for bookings! Your listing is now live and discoverable by renters.
      </Typography>

      {listing && (
        <div className="bg-surface-subtle border border-border-subtle rounded-2xl p-4 mb-8 text-left max-w-sm mx-auto shadow-sm flex gap-4 items-center">
          <div className="w-16 h-16 bg-surface-lowest rounded-xl overflow-hidden shrink-0 border border-border-subtle relative">
            {listing.images && (Array.isArray(listing.images) ? listing.images.length > 0 : Boolean(listing.images)) ? (
              <img src={Array.isArray(listing.images) ? listing.images[0] : listing.images} alt={listing.title} className="object-cover w-full h-full" />
            ) : (
              <div className="w-full h-full flex items-center justify-center text-text-muted">
                <Tag className="w-6 h-6" />
              </div>
            )}
          </div>
          <div>
            <Typography variant="body-md" className="font-bold text-text-primary truncate block mb-1">
              {listing.title}
            </Typography>
            <div className="flex items-center gap-3 text-xs text-text-secondary">
              <span className="font-semibold text-brand-primary">₹{listing.price_per_day}/day</span>
              <span className="flex items-center gap-1"><MapPin className="w-3 h-3" /> {listing.city}</span>
            </div>
          </div>
        </div>
      )}

      <div className="flex flex-col sm:flex-row items-center justify-center gap-4 mt-8">
        {id && (
          <Button
            asChild
            variant="primary"
            size="lg"
            className="w-full sm:w-auto rounded-full font-bold shadow-md hover:shadow-lg active:scale-95 transition-all"
          >
            <Link href={`/listings/${id}`}>
              View Listing <ArrowRight className="w-4 h-4 ml-2" />
            </Link>
          </Button>
        )}
        <Button
          asChild
          variant="outline"
          size="lg"
          className="w-full sm:w-auto rounded-full font-bold bg-surface-lowest active:scale-95 transition-all"
        >
          <Link href="/dashboard">
            <LayoutDashboard className="w-4 h-4 mr-2" /> Go to Dashboard
          </Link>
        </Button>
      </div>
    </>
  );
}

export default function PublishedSuccessPage() {
  return (
    <PageContainer className="py-12 md:py-24 max-w-2xl text-center">
      <Suspense fallback={<div className="h-40 animate-pulse bg-surface-subtle rounded-3xl" />}>
        <SuccessContent />
      </Suspense>
    </PageContainer>
  );
}
