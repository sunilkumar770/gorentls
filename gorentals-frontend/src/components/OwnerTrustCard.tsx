import React from "react";
import { Star, ShieldCheck, Clock, PackageCheck, Lock } from "lucide-react";

export interface OwnerTrustData {
  kycVerified: boolean;
  onTimeReturnRate: number;
  completionRate: number;
  avgRating: number | null;
  totalCompletedRentals: number;
  ratingSource?: 'PLATFORM' | 'GOOGLE' | 'NONE';
  googleRating?: number | null;
  googleReviewCount?: number | null;
}

function computeTrustScore(data: OwnerTrustData): number {
  const kycScore = data.kycVerified ? 5 : 2;
  const onTimeScore = (data.onTimeReturnRate / 100) * 5;
  const completionScore = (data.completionRate / 100) * 5;
  const ratingScore = data.avgRating ?? 4.0;

  const weighted =
    kycScore * 0.25 + onTimeScore * 0.25 + completionScore * 0.25 + ratingScore * 0.25;

  return Math.round(weighted * 10) / 10;
}

function trustLabel(score: number, totalRentals: number): string {
  if (totalRentals === 0) return "New Owner";
  if (score >= 4.5) return "Excellent Owner";
  if (score >= 3.5) return "Good Owner";
  if (score >= 2.5) return "Fair Owner";
  return "Building Trust";
}

function StarRow({ value }: { value: number }) {
  const stars = [];
  for (let i = 1; i <= 5; i++) {
    const fill = value >= i ? "full" : value >= i - 0.5 ? "half" : "empty";
    stars.push(
      <span key={i} className="relative inline-block w-5 h-5">
        <Star className="w-5 h-5 text-gray-200 dark:text-slate-700 absolute" fill="currentColor" />
        {fill !== "empty" && (
          <span
            className="absolute overflow-hidden top-0 left-0 h-full"
            style={{ width: fill === "half" ? "50%" : "100%" }}
          >
            <Star className="w-5 h-5 text-amber-400" fill="currentColor" />
          </span>
        )}
      </span>
    );
  }
  return <div className="flex gap-0.5">{stars}</div>;
}

export default function OwnerTrustCard({ data }: { data: OwnerTrustData }) {
  const isPlatform = data.ratingSource === 'PLATFORM' || (data.totalCompletedRentals > 0 && data.avgRating !== null);
  const isGoogle = data.ratingSource === 'GOOGLE' || (!isPlatform && data.googleRating && Number(data.googleRating) > 0);
  
  const score = isPlatform ? (data.avgRating ?? computeTrustScore(data)) : (isGoogle ? Number(data.googleRating) : null);
  const label = isPlatform ? trustLabel(score!, data.totalCompletedRentals) : (isGoogle ? "Google Verified Store" : "New Owner");

  return (
    <div className="rounded-2xl border border-gray-200 dark:border-slate-800 bg-white dark:bg-slate-900 shadow-sm p-5 max-w-md w-full">
      <div className="flex items-center gap-2 mb-1">
        <ShieldCheck className="w-5 h-5 text-emerald-600" />
        <h3 className="font-semibold text-gray-900 dark:text-gray-100 text-base">Trusted owner</h3>
      </div>
      <p className="text-sm text-gray-500 dark:text-gray-400 mb-4">Verified and reliable on GoRentls</p>

      {isPlatform ? (
        <>
          <div className="flex items-center gap-3 mb-1">
            <StarRow value={score!} />
            <span className="font-semibold text-gray-900 dark:text-gray-100">{score!.toFixed(1)}</span>
            <span className="text-sm text-gray-600 dark:text-gray-400">{label}</span>
          </div>
          <p className="text-xs text-gray-400 dark:text-gray-500 mb-4">
            Based on {data.totalCompletedRentals} completed rental{data.totalCompletedRentals > 1 ? 's' : ''}
          </p>
        </>
      ) : isGoogle ? (
        <>
          <div className="flex flex-wrap items-center gap-2.5 mb-1">
            <StarRow value={score!} />
            <span className="font-semibold text-gray-900 dark:text-gray-100">{score!.toFixed(1)}</span>
            <span className="text-xs font-bold text-blue-600 dark:text-blue-400 bg-blue-50 dark:bg-blue-950/40 px-2.5 py-0.5 rounded-full border border-blue-200/50">
              via Google Maps
            </span>
          </div>
          <p className="text-xs text-gray-500 dark:text-gray-400 mb-4 font-medium">
            ★ {score!.toFixed(1)} ({data.googleReviewCount ?? 0} Google reviews) — via Google Maps
          </p>
        </>
      ) : (
        <p className="text-sm font-medium text-gray-600 dark:text-gray-400 mb-4">
          New Owner — no reviews yet
        </p>
      )}

      <div className="space-y-2 mb-4">
        <div className="flex items-center gap-2 text-sm text-gray-700 dark:text-gray-300">
          <ShieldCheck className="w-4 h-4 text-emerald-500 flex-shrink-0" />
          {data.kycVerified ? "Identity verified" : "Identity not verified"}
        </div>
        {isPlatform && (
          <>
            <div className="flex items-center gap-2 text-sm text-gray-700 dark:text-gray-300 whitespace-nowrap">
              <Clock className="w-4 h-4 text-emerald-500 flex-shrink-0" />
              <span className="whitespace-nowrap">{data.onTimeReturnRate}% on-time handovers</span>
            </div>
            <div className="flex items-center gap-2 text-sm text-gray-700 dark:text-gray-300 whitespace-nowrap">
              <PackageCheck className="w-4 h-4 text-emerald-500 flex-shrink-0" />
              <span className="whitespace-nowrap">{data.completionRate === 100 ? "No cancellations" : `${data.completionRate}% completion rate`}</span>
            </div>
          </>
        )}
      </div>

      <div className="flex items-center gap-2 bg-blue-50 dark:bg-blue-950/40 text-blue-700 dark:text-blue-300 text-xs rounded-lg px-3 py-2">
        <Lock className="w-4 h-4 flex-shrink-0" />
        Payments are protected until your rental starts.
      </div>
    </div>
  );
}
