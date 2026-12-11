"use client";

import { useState, useEffect } from "react";
import { X, Shield } from "lucide-react";

export function CookieConsent() {
  const [showBanner, setShowBanner] = useState(false);

  useEffect(() => {
    // Check if user has already made a choice
    const consent = localStorage.getItem("gorentals_cookie_consent");
    if (!consent) {
      // Show banner with a small delay for better visual entry
      const timer = setTimeout(() => setShowBanner(true), 1500);
      return () => clearTimeout(timer);
    }
  }, []);

  const handleAcceptAll = () => {
    localStorage.setItem("gorentals_cookie_consent", "accept_all");
    setShowBanner(false);
  };

  const handleRejectNonEssential = () => {
    localStorage.setItem("gorentals_cookie_consent", "essential_only");
    setShowBanner(false);
  };

  if (!showBanner) return null;

  return (
    <div className="fixed bottom-[calc(env(safe-area-inset-bottom)+5.5rem)] md:bottom-6 left-4 right-4 md:left-auto md:max-w-md bg-slate-900/95 dark:bg-slate-950/95 backdrop-blur-md border border-slate-800 text-slate-100 rounded-3xl p-5 sm:p-6 shadow-[0_16px_40px_rgba(0,0,0,0.4)] z-50 animate-in slide-in-from-bottom duration-300">
      <div className="flex items-start gap-4">
        <div className="w-10 h-10 bg-indigo-500/10 text-indigo-400 rounded-xl flex items-center justify-center shrink-0 border border-indigo-500/20">
          <Shield className="w-5 h-5" />
        </div>
        <div className="space-y-3 flex-1 min-w-0">
          <div className="flex items-center justify-between">
            <h3 className="font-extrabold text-sm tracking-tight text-white">Privacy &amp; Cookie Consent</h3>
            <button 
              onClick={handleRejectNonEssential}
              className="text-slate-400 hover:text-white transition-colors p-2 min-h-[44px] min-w-[44px] flex items-center justify-center hover:bg-slate-800 rounded-xl cursor-pointer"
              aria-label="Close cookie consent"
            >
              <X className="w-4 h-4" />
            </button>
          </div>
          <p className="text-xs text-slate-300 leading-relaxed font-medium">
            GoRentls uses cookies to ensure secure escrow payments, verify owner identities, and analyze traffic. By clicking &quot;Accept All&quot;, you consent to our data processing under the DPDP Act guidelines.
          </p>
          <div className="flex flex-col sm:flex-row gap-2.5 pt-1">
            <button
              onClick={handleAcceptAll}
              className="flex-1 h-11 min-h-[44px] bg-indigo-600 hover:bg-indigo-700 text-white font-bold text-xs rounded-xl transition-all duration-200 active:scale-95 shadow-sm flex items-center justify-center cursor-pointer"
            >
              Accept All
            </button>
            <button
              onClick={handleRejectNonEssential}
              className="flex-1 h-11 min-h-[44px] bg-slate-800 hover:bg-slate-700 text-slate-200 font-bold text-xs rounded-xl border border-slate-700 transition-all duration-200 active:scale-95 flex items-center justify-center cursor-pointer"
            >
              Essential Only
            </button>
          </div>
        </div>
      </div>
    </div>
  );
}
