// src/app/(dashboard)/owner/compliance/StepProgressBar.tsx
import React from 'react';
import { type WizardStep } from './types';
import { CheckCircle2, Cloud, CloudOff, RefreshCw } from 'lucide-react';

interface StepProgressBarProps {
  currentStep: WizardStep;
  onStepClick?: (step: WizardStep) => void;
  maxVisitedStep: WizardStep;
  saveStatus: 'idle' | 'saving' | 'saved' | 'error' | 'synced';
}

const STEP_TITLES: Record<WizardStep, string> = {
  1: 'Identity & Address',
  2: 'GST Registration & Declarations',
  3: 'Collection & Bank Settlement',
  4: 'Review & Submit',
};

export const StepProgressBar: React.FC<StepProgressBarProps> = ({
  currentStep,
  onStepClick,
  maxVisitedStep,
  saveStatus,
}) => {
  const steps: WizardStep[] = [1, 2, 3, 4];
  const percentComplete = ((currentStep - 1) / 3) * 100;

  return (
    <div className="w-full space-y-3 mb-6" data-testid="wizard-progress-bar">
      {/* Top row: Slim Step Label & Autosave Status */}
      <div className="flex items-center justify-between text-xs sm:text-sm">
        <div className="flex items-center gap-2">
          <span className="font-semibold text-brand-600 bg-brand-50 px-2.5 py-1 rounded-full border border-brand-100 dark:bg-brand-950/40 dark:border-brand-800">
            Step {currentStep} of 4
          </span>
          <span className="font-medium text-text-primary hidden sm:inline">
            {STEP_TITLES[currentStep]}
          </span>
        </div>

        {/* Autosave status indicator */}
        <div className="flex items-center gap-1.5 text-xs text-text-tertiary">
          {saveStatus === 'saving' && (
            <>
              <RefreshCw className="w-3.5 h-3.5 animate-spin text-brand-500" />
              <span>Saving draft...</span>
            </>
          )}
          {saveStatus === 'saved' && (
            <>
              <Cloud className="w-3.5 h-3.5 text-status-success-text" />
              <span className="text-status-success-text">Draft saved</span>
            </>
          )}
          {saveStatus === 'synced' && (
            <>
              <Cloud className="w-3.5 h-3.5 text-brand-500" />
              <span className="text-brand-500">Draft synced</span>
            </>
          )}
          {saveStatus === 'error' && (
            <>
              <CloudOff className="w-3.5 h-3.5 text-status-error-text" />
              <span className="text-status-error-text">Autosave failed</span>
            </>
          )}
          {saveStatus === 'idle' && (
            <>
              <Cloud className="w-3.5 h-3.5 text-text-muted" />
              <span className="text-text-muted">Draft ready</span>
            </>
          )}
        </div>
      </div>

      {/* Slim progress bar line */}
      <div className="relative w-full h-1.5 bg-surface-subtle rounded-full overflow-hidden">
        <div
          className="absolute top-0 left-0 h-full bg-brand-600 transition-all duration-300 ease-out"
          style={{ width: `${percentComplete === 0 ? 12 : percentComplete}%` }}
        />
      </div>

      {/* Stepper pills for accessibility and navigation */}
      <nav aria-label="Onboarding Wizard Steps" className="grid grid-cols-4 gap-2 pt-1">
        {steps.map((step) => {
          const isActive = step === currentStep;
          const isCompleted = step < currentStep;
          const isClickable = onStepClick && step <= maxVisitedStep;

          return (
            <button
              key={step}
              type="button"
              disabled={!isClickable}
              onClick={() => isClickable && onStepClick?.(step)}
              aria-current={isActive ? 'step' : undefined}
              className={`flex items-center gap-2 p-2 min-h-[44px] rounded-lg text-left transition-colors text-xs ${
                isActive
                  ? 'bg-surface-raised font-semibold text-brand-600 border border-brand-200 dark:border-brand-800'
                  : isCompleted
                  ? 'text-text-secondary hover:bg-surface-subtle cursor-pointer'
                  : 'text-text-muted cursor-not-allowed opacity-60'
              }`}
            >
              <div
                className={`w-5 h-5 rounded-full flex items-center justify-center text-[10px] shrink-0 font-bold ${
                  isActive
                    ? 'bg-brand-600 text-white'
                    : isCompleted
                    ? 'bg-status-success-bg text-status-success-text border border-status-success-border'
                    : 'bg-surface-subtle text-text-muted border border-border-subtle'
                }`}
              >
                {isCompleted ? <CheckCircle2 className="w-3.5 h-3.5" /> : step}
              </div>
              <span className="truncate hidden md:inline">{STEP_TITLES[step]}</span>
            </button>
          );
        })}
      </nav>
    </div>
  );
};
