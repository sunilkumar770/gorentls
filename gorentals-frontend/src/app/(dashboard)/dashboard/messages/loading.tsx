import React from 'react';
import { Loader2 } from 'lucide-react';

export default function MessagesLoading() {
  return (
    <div className="h-[calc(100vh-8rem)] flex overflow-hidden rounded-3xl border border-slate-200 dark:border-slate-800 bg-white dark:bg-slate-900 shadow-sm animate-pulse">
      {/* Left panel skeleton */}
      <div className="hidden md:flex w-80 lg:w-96 border-r border-slate-200 dark:border-slate-800 flex-col shrink-0 p-5 space-y-4">
        <div className="h-9 bg-slate-100 dark:bg-slate-800 rounded-xl w-full"></div>
        <div className="space-y-3">
          {[...Array(5)].map((_, i) => (
            <div key={i} className="flex items-center gap-3 py-3 border-b border-slate-100 dark:border-slate-800">
              <div className="w-10 h-10 rounded-full bg-slate-200 dark:bg-slate-800 shrink-0"></div>
              <div className="flex-1 space-y-2">
                <div className="h-3.5 bg-slate-200 dark:bg-slate-800 rounded w-1/3"></div>
                <div className="h-3 bg-slate-100 dark:bg-slate-800 rounded w-2/3"></div>
              </div>
            </div>
          ))}
        </div>
      </div>

      {/* Right panel loading spinner */}
      <div className="flex-1 flex flex-col items-center justify-center bg-slate-50 dark:bg-slate-950/20 gap-3">
        <Loader2 className="w-8 h-8 text-brand-600 animate-spin" />
        <p className="text-xs font-bold text-text-secondary uppercase tracking-widest">
          Retrieving messages stream...
        </p>
      </div>
    </div>
  );
}
