// src/components/kyc/KYCStepper.tsx
'use client';

import React from 'react';
import Link from 'next/link';
import { CheckCircle2, Building2, Receipt, Wallet, FileCheck } from 'lucide-react';

export interface KYCStepperProps {
  currentStep: 0 | 1 | 2 | 3;
  maxCompletedStep?: number;
}

const STEPS = [
  { step: 0, title: 'Store Details', href: '/dashboard/kyc', icon: Building2 },
  { step: 1, title: 'GST Declaration', href: '/dashboard/kyc/gst', icon: Receipt },
  { step: 2, title: 'Payout (UPI)', href: '/dashboard/kyc/payout', icon: Wallet },
  { step: 3, title: 'Review & Submit', href: '/dashboard/kyc/review', icon: FileCheck },
];

export const KYCStepper: React.FC<KYCStepperProps> = ({ currentStep, maxCompletedStep = 0 }) => {
  const currentStepInfo = STEPS.find((s) => s.step === currentStep) || STEPS[0];

  return (
    <div className="w-full bg-white dark:bg-slate-900 border-b border-slate-200 dark:border-slate-800 py-4 px-4 sm:px-8 mb-6">
      {/* Mobile Top Indicator */}
      <div className="sm:hidden mb-2">
        <div className="flex items-center justify-between text-xs font-semibold text-slate-500 uppercase tracking-wider mb-1">
          <span>{currentStep === 0 ? 'Store Verification' : `Step ${currentStep} of 3`}</span>
          <span className="text-brand-primary font-bold">{currentStepInfo.title}</span>
        </div>
        <div className="w-full bg-slate-100 dark:bg-slate-800 h-1.5 rounded-full overflow-hidden">
          <div
            className="bg-brand-primary h-full transition-all duration-300"
            style={{ width: `${(Math.max(1, currentStep + 1) / STEPS.length) * 100}%` }}
          />
        </div>
      </div>

      {/* Desktop Stepper */}
      <nav aria-label="KYC Progress Stepper" className="hidden sm:flex items-center justify-between max-w-4xl mx-auto">
        {STEPS.map((stepItem, index) => {
          const isCompleted = stepItem.step < currentStep || stepItem.step <= maxCompletedStep;
          const isCurrent = stepItem.step === currentStep;
          const isClickable = stepItem.step <= Math.max(currentStep, maxCompletedStep);
          const Icon = stepItem.icon;

          const content = (
            <div className="flex items-center gap-3">
              <div
                className={`w-9 h-9 rounded-full flex items-center justify-center font-bold text-sm transition-all duration-200 ${
                  isCurrent
                    ? 'bg-brand-primary text-white shadow-md ring-4 ring-brand-primary/20'
                    : isCompleted && !isCurrent
                    ? 'bg-emerald-500 text-white'
                    : 'bg-slate-100 dark:bg-slate-800 text-slate-400'
                }`}
              >
                {isCompleted && !isCurrent ? (
                  <CheckCircle2 className="w-5 h-5" />
                ) : (
                  <Icon className="w-4 h-4" />
                )}
              </div>
              <div className="flex flex-col">
                <span className="text-[11px] font-bold uppercase tracking-wider text-slate-400">
                  {stepItem.step === 0 ? 'Start' : `Step ${stepItem.step}`}
                </span>
                <span
                  className={`text-xs font-semibold whitespace-nowrap ${
                    isCurrent
                      ? 'text-brand-primary font-bold'
                      : isCompleted
                      ? 'text-slate-800 dark:text-slate-200'
                      : 'text-slate-400'
                  }`}
                >
                  {stepItem.title}
                </span>
              </div>
            </div>
          );

          return (
            <React.Fragment key={stepItem.step}>
              {isClickable ? (
                <Link
                  href={stepItem.href}
                  className="group focus:outline-none focus:ring-2 focus:ring-brand-primary/50 rounded-lg p-1"
                >
                  {content}
                </Link>
              ) : (
                <div className="cursor-not-allowed opacity-60">{content}</div>
              )}

              {index < STEPS.length - 1 && (
                <div
                  className={`flex-1 h-0.5 mx-3 sm:mx-4 transition-colors ${
                    stepItem.step < currentStep
                      ? 'bg-emerald-500'
                      : 'bg-slate-200 dark:bg-slate-800'
                  }`}
                />
              )}
            </React.Fragment>
          );
        })}
      </nav>
    </div>
  );
};
