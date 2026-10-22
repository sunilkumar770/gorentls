import { describe, it, expect } from 'vitest';
import { resolveOwnerKycStateFromData } from '@/lib/kyc/getOwnerKycState';
import { CHECKLIST_COPY, KYC_BANNER_COPY, INSTANT_BOOKING_COPY } from '@/constants/kyc-dashboard';

describe('Owner Dashboard KYC Lifecycle & State Transitions (E2E Integration)', () => {
  it('Transition 1: Owner lands on dashboard with no KYC submitted yet (Regression check)', () => {
    const kycState = resolveOwnerKycStateFromData({
      app: null,
      draft: null,
      payoutMethod: null,
      profileKycStatus: 'PENDING',
    });

    expect(kycState.state).toBe('not_started');
    expect(kycState.hasUpi).toBe(false);
    expect(kycState.submittedAt).toBeNull();

    // Verify copy mapping
    const bannerCopy = KYC_BANNER_COPY[kycState.state];
    const expectedTitle = 'titlePrefix' in bannerCopy
      ? `${bannerCopy.titlePrefix}${kycState.currentStep ?? 1}${bannerCopy.titleSuffix}`
      : bannerCopy.title;
    expect(expectedTitle).toBe('Complete Store KYC Verification');
    expect(CHECKLIST_COPY.items.kyc.ctaLabels.todo).toBe('Verify KYC');
    expect(INSTANT_BOOKING_COPY.stateDescriptions.not_started).toContain('Complete store verification');
  });

  it('Transition 2: Owner saves intermediate KYC draft (Step 2 - GST completed)', () => {
    const kycState = resolveOwnerKycStateFromData({
      app: null,
      draft: { current_step: 2, step_data: { store: {}, gst: {} } },
      payoutMethod: null,
      profileKycStatus: 'PENDING',
    });

    expect(kycState.state).toBe('draft');
    expect(kycState.currentStep).toBe(2);
    expect(CHECKLIST_COPY.items.kyc.descriptions.draft(kycState.currentStep)).toBe(
      'Resume saved KYC draft (Step 2 of 3 completed).'
    );
  });

  it('Transition 3: Owner submits KYC -> Lands on Dashboard with "Submitted" banner & "In review" chip', () => {
    const submittedTimestamp = '2026-10-22T08:00:00.000Z';
    const kycState = resolveOwnerKycStateFromData({
      app: {
        status: 'SUBMITTED',
        submitted_at: submittedTimestamp,
        reviewed_at: null,
        admin_notes: null,
        rejection_reason: null,
      },
      draft: { current_step: 3, step_data: {} },
      payoutMethod: { upi_id: 'owner.store@okhdfcbank' },
      profileKycStatus: 'SUBMITTED',
    });

    expect(kycState.state).toBe('submitted');
    expect(kycState.submittedAt).toBe(submittedTimestamp);
    expect(kycState.hasUpi).toBe(true);
    expect(kycState.payoutUpiId).toBe('owner.store@okhdfcbank');

    // Checklist calculations
    // KYC = in_review (0.5), Payout = done (1.0), 2 listings = todo (0)
    // Score = 1.5 / 4 = 37.5% -> 38%
    const doneCount = 1; // Payout method
    const inReviewCount = 1; // KYC
    const headerCounter = CHECKLIST_COPY.header.progressText(doneCount, inReviewCount);
    expect(headerCounter).toBe('1 of 4 done, 1 in review');

    // Instant booking card copy
    expect(INSTANT_BOOKING_COPY.stateDescriptions.submitted).toBe(
      'Available after your KYC is approved. Review in progress (usually 24–48 hours).'
    );
  });

  it('Transition 4: Admin reviews and requests changes -> Dashboard updates to amber "Changes Requested" banner', () => {
    const adminNote = 'Please upload a clearer image of your store entrance board with name visible.';
    const kycState = resolveOwnerKycStateFromData({
      app: {
        status: 'CHANGES_REQUESTED',
        submitted_at: '2026-10-22T08:00:00.000Z',
        reviewed_at: '2026-10-22T08:30:00.000Z',
        admin_notes: adminNote,
        rejection_reason: null,
      },
      draft: null,
      payoutMethod: { upi_id: 'owner.store@okhdfcbank' },
      profileKycStatus: 'CHANGES_REQUESTED',
    });

    expect(kycState.state).toBe('changes_requested');
    expect(kycState.adminNote).toBe(adminNote);
    expect(kycState.reviewedAt).toBe('2026-10-22T08:30:00.000Z');

    // Checklist item status
    expect(CHECKLIST_COPY.statusChips.needs_action.label).toBe('Needs action');
    expect(CHECKLIST_COPY.items.kyc.ctaLabels.needs_action).toBe('Fix now');
  });

  it('Transition 5: Admin approves KYC -> Dashboard updates to "Approved", Instant Booking enables', () => {
    const kycState = resolveOwnerKycStateFromData({
      app: {
        status: 'APPROVED',
        submitted_at: '2026-10-22T08:00:00.000Z',
        reviewed_at: '2026-10-22T09:00:00.000Z',
        admin_notes: null,
        rejection_reason: null,
      },
      draft: null,
      payoutMethod: { upi_id: 'owner.store@okhdfcbank' },
      profileKycStatus: 'APPROVED',
    });

    expect(kycState.state).toBe('approved');
    expect(kycState.hasUpi).toBe(true);

    const isOwnerVerified = kycState.state === 'approved';
    expect(isOwnerVerified).toBe(true);

    // Instant booking enables
    expect(INSTANT_BOOKING_COPY.stateDescriptions.approved).toContain('Automate your rental pipeline');
  });

  it('Transition 6: Refresh maintains state idempotency across repeated invocations', () => {
    const rawData = {
      app: {
        status: 'SUBMITTED',
        submitted_at: '2026-10-22T08:00:00.000Z',
        reviewed_at: null,
        admin_notes: null,
        rejection_reason: null,
      },
      draft: { current_step: 3, step_data: {} },
      payoutMethod: { upi_id: 'store@upi' },
      profileKycStatus: 'SUBMITTED',
    };

    const run1 = resolveOwnerKycStateFromData(rawData);
    const run2 = resolveOwnerKycStateFromData(rawData);
    const run3 = resolveOwnerKycStateFromData(rawData);

    expect(run1).toEqual(run2);
    expect(run2).toEqual(run3);
  });

  it('Transition 7: Store Onboarding Profile KYC_SUBMITTED integrates seamlessly into Dashboard KYC state', () => {
    const rawData = {
      app: null,
      draft: null,
      payoutMethod: null,
      profileKycStatus: 'PENDING',
      storeProfile: {
        onboarding_status: 'KYC_SUBMITTED',
        created_at: '2026-10-22T10:15:00.000Z',
        updated_at: '2026-10-22T10:15:00.000Z',
      },
    };

    const kycState = resolveOwnerKycStateFromData(rawData);
    expect(kycState.state).toBe('submitted');
    expect(kycState.submittedAt).toBe('2026-10-22T10:15:00.000Z');
    expect(kycState.currentStep).toBe(3);
  });
});
