// src/constants/kyc-dashboard.ts
// Centralized copy and UI constants for Owner Dashboard KYC, Checklist, and Action Cards.
// Ensures strict WCAG AA accessibility, uniform tone, and single-source-of-truth maintenance.

export type KycLifecycleState =
  | 'not_started'
  | 'draft'
  | 'submitted'
  | 'changes_requested'
  | 'approved'
  | 'rejected';

export type ChecklistItemStatus =
  | 'todo'
  | 'in_progress'
  | 'in_review'
  | 'needs_action'
  | 'done';

export const KYC_TIMELINE_STEPS = [
  { id: 'submitted', label: 'Submitted', description: 'Application received' },
  { id: 'under_review', label: 'Under review', description: 'Compliance audit' },
  { id: 'decision', label: 'Decision', description: 'Store verification' },
  { id: 'payouts_active', label: 'Payouts active', description: 'Automated escrow' },
] as const;

export const KYC_BANNER_COPY = {
  not_started: {
    title: 'Complete Store KYC Verification',
    description: 'Verify your business and identity to accept automated bookings and receive direct UPI escrow payouts.',
    cta: 'Start KYC',
    href: '/dashboard/kyc',
    badge: 'Action required',
    badgeVariant: 'warning',
    ariaLabel: 'KYC not started alert banner',
  },
  draft: {
    title: 'KYC step 1 of 4 saved',
    titlePrefix: 'KYC step ',
    titleSuffix: ' of 4 saved',
    description: 'Your progress is securely saved. Complete the remaining steps to submit your store for rapid review.',
    cta: 'Continue KYC',
    href: '/dashboard/kyc',
    badge: 'Draft in progress',
    badgeVariant: 'info',
    ariaLabel: 'KYC draft in progress banner',
  },
  submitted: {
    title: 'Store KYC Under Review',
    submittedOnPrefix: 'Submitted on ',
    reviewTimeframe: 'Our compliance team usually completes reviews within 24–48 hours.',
    cta: 'View submission',
    href: '/dashboard/kyc/review',
    badge: 'Under review',
    badgeVariant: 'review',
    ariaLabel: 'KYC submission under review banner',
  },
  changes_requested: {
    title: 'Changes Requested on KYC',
    fallbackNote: 'Our compliance team needs a few updates to verify your store details or government documents.',
    cta: 'Fix and resubmit',
    href: '/dashboard/kyc',
    badge: 'Needs action',
    badgeVariant: 'warning',
    ariaLabel: 'KYC changes requested alert banner',
  },
  approved: {
    title: 'Store KYC Verified & Active',
    description: 'Your store is fully certified. Manage your store profile, publish fleet vehicles, and accept bookings.',
    cta: 'View store profile',
    href: '/owner/profile',
    badge: 'Verified',
    badgeVariant: 'success',
    ariaLabel: 'KYC verified confirmation banner',
  },
  rejected: {
    title: 'Store KYC Application Declined',
    fallbackReason: 'Your verification could not be completed with the submitted documentation.',
    cta: 'Contact support',
    href: 'mailto:support@gorentls.com?subject=KYC%20Verification%20Appeal',
    badge: 'Declined',
    badgeVariant: 'danger',
    ariaLabel: 'KYC application rejected alert banner',
  },
} as const;

export const CHECKLIST_COPY = {
  header: {
    eyebrow: 'Owner Onboarding',
    title: 'Store Activation Checklist',
    description: 'Complete these readiness milestones to launch your store, accept automated bookings, and unlock full real-time analytics.',
    progressText: (done: number, inReview: number) =>
      inReview > 0
        ? `${done} of 4 done, ${inReview} in review`
        : `${done} of 4 completed`,
  },
  statusChips: {
    todo: { label: 'To do', variant: 'neutral' },
    in_progress: { label: 'In progress', variant: 'info' },
    in_review: { label: 'In review (50%)', variant: 'review' },
    needs_action: { label: 'Needs action', variant: 'warning' },
    done: { label: 'Done', variant: 'success' },
  },
  items: {
    kyc: {
      title: 'Complete KYC Verification',
      descriptions: {
        not_started: 'Submit government identification to enable active payout routing and store approval.',
        draft: (step: number) => `Resume saved KYC draft (Step ${Math.min(4, Math.max(1, step + 1))} of 4).`,
        submitted: 'Application submitted and currently under compliance review (24–48 hours).',
        changes_requested: 'Compliance requested revisions. Click to review remarks and update.',
        approved: 'Government identification and store registration verified.',
        rejected: 'Verification declined. Review remarks or contact compliance support.',
      },
      ctaLabels: {
        todo: 'Verify KYC',
        in_progress: 'Continue',
        in_review: 'View status',
        needs_action: 'Fix now',
        done: 'Verified',
      },
      href: '/dashboard/kyc',
      reviewHref: '/dashboard/kyc/review',
    },
    listing: {
      title: 'Add First Listing',
      description: 'Upload vehicle photos, set daily rental rates, and provide seating/transmission specifications.',
      ctaLabels: {
        todo: '+ Add Listing',
        done: 'Listing Added',
      },
      href: '/create-listing',
    },
    publish: {
      title: 'Publish Listing',
      descriptions: {
        todo: 'Make your listing discoverable to renters across your local coverage pincodes.',
        in_review: 'Listings remain in draft mode until your store KYC verification completes.',
        done: 'Listings published and visible to customers on GoRentls.',
      },
      ctaLabels: {
        todo: 'Review Drafts',
        in_review: 'Held for KYC',
        done: 'Published',
      },
      href: '/dashboard/listings',
    },
    payouts: {
      title: 'Payout method',
      descriptions: {
        todo: 'Connect your primary UPI VPA to receive automated escrow disbursements.',
        done: (upiId: string) => `Primary UPI linked: ${upiId}. Automated daily disbursements active.`,
      },
      ctaLabels: {
        todo: 'Configure UPI',
        done: 'Edit UPI',
      },
      href: '/dashboard/kyc/payout',
      payoutsHref: '/dashboard/payouts',
    },
  },
} as const;

export const INSTANT_BOOKING_COPY = {
  eyebrow: 'Preference Settings',
  title: 'Instant booking',
  lockedTooltip: 'Store verification required to enable instant auto-approvals.',
  stateDescriptions: {
    approved: 'Automate your rental pipeline. Let renters book instantly when your vehicle is available, or manually verify each inquiry to match your schedule.',
    submitted: 'Available after your KYC is approved. Review in progress (usually 24–48 hours).',
    changes_requested: 'Available after your updated KYC is approved. Please fix the requested items.',
    draft: 'Available after your KYC is approved. Resume your saved draft to submit.',
    not_started: 'Available after your KYC is approved. Complete store verification to activate.',
    rejected: 'Instant booking is locked because your verification was declined. Contact support.',
  },
  toggleLabels: {
    manual: 'Manual Review',
    instant: 'Instant Auto',
  },
} as const;

export const STAT_CARDS_COPY = {
  emptyHint: 'Data appears after your first booking',
  mutedStateText: '0 active rentals',
} as const;

export const NEXT_BEST_ACTION_COPY = {
  cardTitle: 'Next Best Action',
  priorities: {
    needs_action: {
      badge: 'Urgent',
      title: 'Fix KYC Revisions',
      description: 'Our compliance team requested updates to your store KYC application. Update now to resume review.',
      cta: 'Fix & Resubmit',
      href: '/dashboard/kyc',
      variant: 'warning',
    },
    continue_kyc: {
      badge: 'Next Step',
      title: 'Complete Your KYC Draft',
      description: 'You have a saved KYC draft. Complete the remaining steps to get your store verified.',
      cta: 'Continue KYC',
      href: '/dashboard/kyc',
      variant: 'info',
    },
    start_kyc: {
      badge: 'Recommended',
      title: 'Verify Your Fleet (KYC)',
      description: 'Submit your government ID and UPI to enable payouts and publish your vehicles to customers.',
      cta: 'Start KYC Now',
      href: '/dashboard/kyc',
      variant: 'brand',
    },
    add_first_listing: {
      badge: 'Inventory',
      title: 'Create Your First Listing',
      description: 'Upload pictures and set daily rental pricing for your fleet so customers can find you.',
      cta: '+ Add Vehicle Listing',
      href: '/create-listing',
      variant: 'brand',
    },
    publish_listing: {
      badge: 'Publishing',
      title: 'Publish Your Draft Listing',
      description: 'Your vehicle listing is ready. Review and publish to make it visible in search.',
      cta: 'Review & Publish',
      href: '/dashboard/listings',
      variant: 'brand',
    },
    store_ready: {
      badge: 'All Caught Up',
      title: 'Store Operational',
      description: 'Your fleet is active and verified. Share your operator link or add more vehicles.',
      cta: 'View Live Listings',
      href: '/dashboard/listings',
      variant: 'success',
    },
  },
} as const;

export const LISTING_PUBLISH_GATE_COPY = {
  inReviewBadge: 'Goes live after verification',
  inReviewNotice: 'Your store KYC is under review. You can create listings now; they will automatically go live once your verification is approved.',
  verifiedNotice: 'Your owner compliance profile is approved. Publishing will make this vehicle live on GoRentls immediately.',
  unverifiedNotice: 'Your owner compliance review is pending. You can save your vehicle configuration as a draft, which can be published once your documents are approved.',
} as const;


export function resolveKycResumeHref(currentStep: number = 0): string {
  if (currentStep <= 0) return '/dashboard/kyc';
  if (currentStep === 1) return '/dashboard/kyc/gst';
  if (currentStep === 2) return '/dashboard/kyc/payout';
  return '/dashboard/kyc/review';
}

export function resolveKycBannerTitle(
  state: keyof typeof KYC_BANNER_COPY,
  draftStep: 0 | 1 | 2 | 3 = 0
): string {
  const entry = KYC_BANNER_COPY[state];
  if ('titlePrefix' in entry && 'titleSuffix' in entry) {
    const clampedStep = Math.min(4, Math.max(1, draftStep + 1));
    return `${entry.titlePrefix}${clampedStep}${entry.titleSuffix}`;
  }
  return entry.title;
}
