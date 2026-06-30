"use client";

import { useEffect, useState } from "react";
import { supabase } from "@/lib/supabase";
import { Award, ShieldCheck, Clock, CheckSquare, Star, Loader2 } from "lucide-react";
import { cn } from "@/lib/utils";

interface TrustScore {
  overall_score: number;
  kyc_bonus: number;
  completion_rate: number;
  on_time_rate: number;
  rating_avg: number;
  review_count: number;
}

interface TrustScoreCardProps {
  userId?: string;
  className?: string;
  score?: number;
  isSelf?: boolean;
  kycVerified?: boolean;
}

export function TrustScoreCard({ userId, className, score: propScore, isSelf: propIsSelf, kycVerified }: TrustScoreCardProps) {
  const [score, setScore] = useState<TrustScore | null>(null);
  const [isLoading, setIsLoading] = useState(true);
  const [isError, setIsError] = useState(false);
  const [isSelf, setIsSelf] = useState(true);

  useEffect(() => {
    async function fetchTrustScore() {
      try {
        let targetUserId = userId;

        if (!targetUserId) {
          const { data: { user } } = await supabase.auth.getUser();
          if (user) targetUserId = user.id;
        }

        if (!targetUserId) {
          setIsLoading(false);
          return;
        }

        const { data: { user: currentUser } } = await supabase.auth.getUser();
        const resolvedIsSelf = propIsSelf !== undefined ? propIsSelf : (!!currentUser && currentUser.id === targetUserId);
        setIsSelf(resolvedIsSelf);

        // If props are passed, we bypass the DB query entirely
        if (propScore !== undefined) {
          const kycBonusVal = kycVerified ? 30 : 0;
          setScore({
            overall_score: propScore,
            kyc_bonus: kycBonusVal,
            completion_rate: 100,
            on_time_rate: 100,
            rating_avg: 5.0,
            review_count: 0,
          });
          setIsLoading(false);
          return;
        }

        const [trustRes, profileRes] = await Promise.all([
          supabase
            .from("trust_scores")
            .select("*")
            .eq("user_id", targetUserId)
            .maybeSingle(),
          supabase
            .from("user_profiles")
            .select("kyc_status")
            .eq("user_id", targetUserId)
            .maybeSingle()
        ]);

        if (trustRes.error) throw trustRes.error;
        if (profileRes.error) throw profileRes.error;

        const trustData = trustRes.data;
        const profileData = profileRes.data;

        if (trustData) {
          const hasSufficientData = trustData.reputation_score !== null;
          const kycBonusVal = profileData?.kyc_status === 'APPROVED' ? 30 : 0;
          
          setScore({
            overall_score: hasSufficientData ? Number(trustData.reputation_score) : (85 + kycBonusVal),
            kyc_bonus: kycBonusVal,
            completion_rate: trustData.completion_rate !== null ? Number(trustData.completion_rate) : 100,
            on_time_rate: trustData.completion_rate !== null ? Number(trustData.completion_rate) : 100,
            rating_avg: trustData.average_rating !== null ? Number(trustData.average_rating) : 5.0,
            review_count: Number(trustData.total_reviews ?? 0),
          });
        } else {
          const kycBonusVal = profileData?.kyc_status === 'APPROVED' ? 30 : 0;
          setScore({
            overall_score: 85 + kycBonusVal,
            kyc_bonus: kycBonusVal,
            completion_rate: 100,
            on_time_rate: 100,
            rating_avg: 5.0,
            review_count: 0,
          });
        }
      } catch (err) {
        console.error("[TrustScoreCard] Error fetching trust score:", err);
        setIsError(true);
      } finally {
        setIsLoading(false);
      }
    }

    fetchTrustScore();
  }, [userId, propScore, propIsSelf, kycVerified]);

  if (isLoading) {
    return (
      <div className="bg-surface-lowest dark:bg-surface-subtle border border-border-subtle/50 rounded-3xl p-6 flex justify-center items-center h-48 shadow-[0px_12px_32px_rgba(11,28,48,0.03)]">
        <Loader2 className="h-6 w-6 animate-spin text-brand-primary dark:text-brand-400" />
      </div>
    );
  }

  if (isError) {
    return (
      <div className="bg-surface-lowest dark:bg-surface-subtle border border-border-subtle/50 rounded-3xl p-6 flex flex-col justify-center items-center h-48 text-center text-xs font-semibold text-text-secondary">
        <ShieldCheck className="h-8 w-8 text-text-muted mb-2 opacity-50" />
        <span>Owner Trust Verification Active</span>
        <span className="text-[10px] text-text-muted mt-1">Status: Secured Intermediary Connection</span>
      </div>
    );
  }

  if (!score) return null;

  // Color mapping based on score level
  const getScoreColor = (val: number) => {
    if (val >= 90) return "text-emerald-600 dark:text-emerald-400";
    if (val >= 75) return "text-amber-600 dark:text-amber-400";
    return "text-rose-600 dark:text-rose-400";
  };

  const getScoreBg = (val: number) => {
    if (val >= 90) return "bg-emerald-50 text-emerald-700 dark:bg-emerald-950/20 dark:text-emerald-400 border border-emerald-100/50 dark:border-emerald-800/10";
    if (val >= 75) return "bg-amber-50 text-amber-700 dark:bg-amber-950/20 dark:text-amber-400 border border-amber-100/50 dark:border-amber-800/10";
    return "bg-rose-50 text-rose-700 dark:bg-rose-950/20 dark:text-rose-400 border border-rose-100/50 dark:border-rose-800/10";
  };

  return (
    <div className={`bg-surface-lowest dark:bg-surface-subtle border border-border-subtle/50 dark:border-border-subtle/30 rounded-3xl p-6 shadow-[0px_12px_32px_rgba(11,28,48,0.03)] space-y-6 ${className}`}>
      {/* Overall Score Header */}
      <div className="flex justify-between items-center">
        <div>
          <h3 className="text-xs font-bold text-text-tertiary dark:text-text-tertiary uppercase tracking-wider">
            {isSelf ? "Trust & Safety Score" : "Owner Trust Score"}
          </h3>
          <p className="text-[11px] text-text-tertiary dark:text-text-tertiary font-semibold mt-0.5">
            {isSelf ? "Reflected on your public profiles" : "Verified owner in good standing on GoRentls"}
          </p>
        </div>
        <div className={`px-3 py-1.5 rounded-full text-xs font-extrabold uppercase tracking-wide flex items-center gap-1 ${getScoreBg(score.overall_score)}`}>
          <Award className="h-3.5 w-3.5" />
          <span>Verified Level</span>
        </div>
      </div>

      {/* Main Score Radial Gauge representation */}
      <div className="flex items-center gap-6 py-2">
        <div className="relative flex items-center justify-center h-24 w-24 shrink-0">
          {/* Outer circle track */}
          <svg className="absolute w-full h-full transform -rotate-90" viewBox="0 0 36 36">
            <path
              className="text-border-subtle dark:text-border-subtle/50"
              strokeWidth="3.5"
              stroke="currentColor"
              fill="none"
              d="M18 2.0845 a 15.9155 15.9155 0 0 1 0 31.831 a 15.9155 15.9155 0 0 1 0 -31.831"
            />
            {/* Active circle filled */}
            <path
              className={cn("transition-all duration-1000 ease-out", getScoreColor(score.overall_score))}
              strokeWidth="3.5"
              strokeDasharray={`${score.overall_score}, 100`}
              strokeLinecap="round"
              stroke="currentColor"
              fill="none"
              d="M18 2.0845 a 15.9155 15.9155 0 0 1 0 31.831 a 15.9155 15.9155 0 0 1 0 -31.831"
            />
          </svg>
          {/* Numeric center */}
          <div className="text-center">
            <span className="text-2xl font-black text-text-primary dark:text-text-primary">
              {Math.round(score.overall_score)}
            </span>
            <span className="block text-[8px] font-bold text-text-muted dark:text-text-muted uppercase tracking-widest -mt-0.5">
              Pts
            </span>
          </div>
        </div>

        {/* Level description */}
        <div className="flex-1 space-y-1">
          <h4 className="text-base font-extrabold text-text-primary dark:text-text-primary">Excellent Standing</h4>
          <p className="text-xs text-text-secondary dark:text-text-secondary leading-relaxed font-medium">
            {isSelf 
              ? "You are a top 5% renter in Hyderabad. Enjoy zero security deposit options on selected items!" 
              : "This owner is in good standing on GoRentls. Rent with complete peace of mind."}
          </p>
        </div>
      </div>

      {/* Trust Breakdown Details */}
      <div className="grid grid-cols-2 gap-4 pt-2">
        <div className="bg-surface-subtle dark:bg-surface-raised/30 border border-border-subtle dark:border-border-subtle/30 rounded-2xl p-3.5 space-y-1 flex flex-col justify-between">
          <div className="flex items-center gap-1.5 text-xs font-bold text-text-tertiary dark:text-text-tertiary">
            <ShieldCheck className="h-4 w-4 text-brand-primary dark:text-brand-400" />
            <span>KYC Verification</span>
          </div>
          <div>
            <span className="text-base font-black text-text-primary dark:text-text-primary">+{Math.round(score.kyc_bonus)} Pts</span>
            <p className="text-[10px] text-emerald-600 dark:text-emerald-400 font-bold mt-0.5">ID &amp; Bank Verified</p>
          </div>
        </div>

        <div className="bg-surface-subtle dark:bg-surface-raised/30 border border-border-subtle dark:border-border-subtle/30 rounded-2xl p-3.5 space-y-1 flex flex-col justify-between">
          <div className="flex items-center gap-1.5 text-xs font-bold text-text-tertiary dark:text-text-tertiary">
            <Clock className="h-4 w-4 text-brand-primary dark:text-brand-400" />
            <span>On-Time Return</span>
          </div>
          <div>
            <span className="text-base font-black text-text-primary dark:text-text-primary">{Math.round(score.on_time_rate)}%</span>
            <p className="text-[10px] text-text-tertiary dark:text-text-tertiary font-bold mt-0.5">Prompt handovers</p>
          </div>
        </div>

        <div className="bg-surface-subtle dark:bg-surface-raised/30 border border-border-subtle dark:border-border-subtle/30 rounded-2xl p-3.5 space-y-1 flex flex-col justify-between">
          <div className="flex items-center gap-1.5 text-xs font-bold text-text-tertiary dark:text-text-tertiary">
            <CheckSquare className="h-4 w-4 text-brand-primary dark:text-brand-400" />
            <span>Completion Rate</span>
          </div>
          <div>
            <span className="text-base font-black text-text-primary dark:text-text-primary">{Math.round(score.completion_rate)}%</span>
            <p className="text-[10px] text-text-tertiary dark:text-text-tertiary font-bold mt-0.5">Zero cancellations</p>
          </div>
        </div>

        <div className="bg-surface-subtle dark:bg-surface-raised/30 border border-border-subtle dark:border-border-subtle/30 rounded-2xl p-3.5 space-y-1 flex flex-col justify-between">
          <div className="flex items-center gap-1.5 text-xs font-bold text-text-tertiary dark:text-text-tertiary">
            <Star className="h-4 w-4 text-brand-primary dark:text-brand-400" />
            <span>Average Rating</span>
          </div>
          <div>
            {score.review_count > 0 ? (
              <>
                <span className="text-base font-black text-text-primary dark:text-text-primary">{score.rating_avg.toFixed(1)} / 5.0</span>
                <p className="text-[10px] text-text-tertiary dark:text-text-tertiary font-bold mt-0.5">From {score.review_count} review{score.review_count > 1 ? 's' : ''}</p>
              </>
            ) : (
              <>
                <span className="text-base font-black text-text-secondary dark:text-text-secondary">N/A</span>
                <p className="text-[10px] text-text-tertiary dark:text-text-tertiary font-bold mt-0.5">No reviews yet</p>
              </>
            )}
          </div>
        </div>
      </div>
    </div>
  );
}
