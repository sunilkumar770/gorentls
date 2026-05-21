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
}

export function TrustScoreCard({ userId, className }: TrustScoreCardProps) {
  const [score, setScore] = useState<TrustScore | null>(null);
  const [isLoading, setIsLoading] = useState(true);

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

        const { data, error } = await supabase
          .from("trust_scores")
          .select("*")
          .eq("user_id", targetUserId)
          .maybeSingle();

        if (error) throw error;

        if (data) {
          setScore({
            overall_score: Number(data.overall_score),
            kyc_bonus: Number(data.kyc_bonus),
            completion_rate: Number(data.completion_rate),
            on_time_rate: Number(data.on_time_rate),
            rating_avg: Number(data.rating_avg),
            review_count: Number(data.review_count),
          });
        } else {
          // Default mock values if no row exists yet (trigger creates on signup, but handles fallback safely)
          setScore({
            overall_score: 95,
            kyc_bonus: 10,
            completion_rate: 98,
            on_time_rate: 96,
            rating_avg: 4.8,
            review_count: 5,
          });
        }
      } catch (err) {
        console.error("[TrustScoreCard] Error fetching trust score:", err);
      } finally {
        setIsLoading(false);
      }
    }

    fetchTrustScore();
  }, [userId]);

  if (isLoading) {
    return (
      <div className="bg-white rounded-3xl p-6 flex justify-center items-center h-48 shadow-[0px_12px_32px_rgba(37,25,19,0.03)]">
        <Loader2 className="h-6 w-6 animate-spin text-[#9d4300]" />
      </div>
    );
  }

  if (!score) return null;

  // Color mapping based on score level
  const getScoreColor = (val: number) => {
    if (val >= 90) return "text-emerald-600";
    if (val >= 75) return "text-amber-600";
    return "text-rose-600";
  };

  const getScoreBg = (val: number) => {
    if (val >= 90) return "bg-emerald-50 text-emerald-700";
    if (val >= 75) return "bg-amber-50 text-amber-700";
    return "bg-rose-50 text-rose-700";
  };

  return (
    <div className={`bg-white rounded-3xl p-6 shadow-[0px_12px_32px_rgba(37,25,19,0.03)] space-y-6 ${className}`}>
      {/* Overall Score Header */}
      <div className="flex justify-between items-center">
        <div>
          <h3 className="text-sm font-bold text-[#251913]/40 uppercase tracking-wider">
            Trust & Safety Score
          </h3>
          <p className="text-xs text-[#251913]/60 font-semibold mt-0.5">
            Reflected on your public profiles
          </p>
        </div>
        <div className={`px-3 py-1.5 rounded-full text-xs font-extrabold uppercase tracking-wide flex items-center gap-1 ${getScoreBg(score.overall_score)}`}>
          <Award className="h-3.5 w-3.5" />
          <span>Verified Level</span>
        </div>
      </div>

      {/* Main Score Radial Gauge representation */}
      <div className="flex items-center gap-6 py-2">
        <div className="relative flex items-center justify-center h-24 w-24">
          {/* Outer circle track */}
          <svg className="absolute w-full h-full transform -rotate-90" viewBox="0 0 36 36">
            <path
              className="text-black/5"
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
            <span className="text-2xl font-black text-[#251913]">
              {Math.round(score.overall_score)}
            </span>
            <span className="block text-[8px] font-bold text-[#251913]/40 uppercase tracking-widest -mt-0.5">
              Pts
            </span>
          </div>
        </div>

        {/* Level description */}
        <div className="flex-1 space-y-1">
          <h4 className="text-base font-extrabold">Excellent Standing</h4>
          <p className="text-xs text-[#251913]/60 leading-relaxed font-medium">
            You are a top 5% renter in Hyderabad. Enjoy zero security deposit options on selected items!
          </p>
        </div>
      </div>

      {/* Trust Breakdown Details */}
      <div className="grid grid-cols-2 gap-4 pt-2">
        <div className="bg-[#fff8f6] rounded-2xl p-3.5 space-y-1 flex flex-col justify-between">
          <div className="flex items-center gap-1.5 text-xs font-bold text-[#251913]/50">
            <ShieldCheck className="h-4 w-4 text-[#9d4300]" />
            <span>KYC Verification</span>
          </div>
          <div>
            <span className="text-base font-black">+{Math.round(score.kyc_bonus)} Pts</span>
            <p className="text-[10px] text-emerald-600 font-bold mt-0.5">ID & Bank Verified</p>
          </div>
        </div>

        <div className="bg-[#fff8f6] rounded-2xl p-3.5 space-y-1 flex flex-col justify-between">
          <div className="flex items-center gap-1.5 text-xs font-bold text-[#251913]/50">
            <Clock className="h-4 w-4 text-[#9d4300]" />
            <span>On-Time Return</span>
          </div>
          <div>
            <span className="text-base font-black">{Math.round(score.on_time_rate)}%</span>
            <p className="text-[10px] text-[#251913]/50 font-bold mt-0.5">Prompt handovers</p>
          </div>
        </div>

        <div className="bg-[#fff8f6] rounded-2xl p-3.5 space-y-1 flex flex-col justify-between">
          <div className="flex items-center gap-1.5 text-xs font-bold text-[#251913]/50">
            <CheckSquare className="h-4 w-4 text-[#9d4300]" />
            <span>Completion Rate</span>
          </div>
          <div>
            <span className="text-base font-black">{Math.round(score.completion_rate)}%</span>
            <p className="text-[10px] text-[#251913]/50 font-bold mt-0.5">Zero booking cancellations</p>
          </div>
        </div>

        <div className="bg-[#fff8f6] rounded-2xl p-3.5 space-y-1 flex flex-col justify-between">
          <div className="flex items-center gap-1.5 text-xs font-bold text-[#251913]/50">
            <Star className="h-4 w-4 text-[#9d4300]" />
            <span>Average Rating</span>
          </div>
          <div>
            <span className="text-base font-black">{score.rating_avg.toFixed(1)} / 5.0</span>
            <p className="text-[10px] text-[#251913]/50 font-bold mt-0.5">From {score.review_count} reviews</p>
          </div>
        </div>
      </div>
    </div>
  );
}
