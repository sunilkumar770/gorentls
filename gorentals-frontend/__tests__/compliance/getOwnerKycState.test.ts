import { describe, it, expect, vi } from 'vitest';
import { resolveOwnerKycStateFromData, type OwnerKycStateResult } from '@/lib/kyc/getOwnerKycState';

describe('getOwnerKycState - State Resolution & Mapping Logic', () => {
  it('resolves "not_started" when no application, no draft, and no profile approval exists', () => {
    const result = resolveOwnerKycStateFromData({
      app: null,
      draft: null,
      payoutMethod: null,
      profileKycStatus: 'PENDING',
    });

    expect(result.state).toBe('not_started');
    expect(result.currentStep).toBe(0);
    expect(result.submittedAt).toBeNull();
    expect(result.reviewedAt).toBeNull();
    expect(result.adminNote).toBeNull();
    expect(result.hasUpi).toBe(false);
  });

  it('resolves "draft" when a kyc_drafts row exists with current_step > 0', () => {
    const result = resolveOwnerKycStateFromData({
      app: null,
      draft: { current_step: 2, step_data: { store: { storeName: 'Camera Studio' } } },
      payoutMethod: null,
      profileKycStatus: 'PENDING',
    });

    expect(result.state).toBe('draft');
    expect(result.currentStep).toBe(2);
    expect(result.submittedAt).toBeNull();
  });

  it('resolves "submitted" when owner_kyc_applications has status SUBMITTED', () => {
    const submittedIso = '2026-10-20T10:00:00Z';
    const result = resolveOwnerKycStateFromData({
      app: {
        status: 'SUBMITTED',
        submitted_at: submittedIso,
        reviewed_at: null,
        admin_notes: null,
        rejection_reason: null,
      },
      draft: null,
      payoutMethod: { upi_id: 'owner@okaxis' },
      profileKycStatus: 'SUBMITTED',
    });

    expect(result.state).toBe('submitted');
    expect(result.submittedAt).toBe(submittedIso);
    expect(result.hasUpi).toBe(true);
    expect(result.payoutUpiId).toBe('owner@okaxis');
  });

  it('resolves "submitted" when status is VIDEO_CALL_SCHEDULED', () => {
    const submittedIso = '2026-10-18T10:00:00Z';
    const result = resolveOwnerKycStateFromData({
      app: {
        status: 'VIDEO_CALL_SCHEDULED',
        submitted_at: submittedIso,
        reviewed_at: null,
        admin_notes: 'Scheduled call for Friday',
        rejection_reason: null,
      },
      draft: null,
      payoutMethod: null,
      profileKycStatus: 'SUBMITTED',
    });

    expect(result.state).toBe('submitted');
    expect(result.submittedAt).toBe(submittedIso);
  });

  it('resolves "changes_requested" and exposes admin notes', () => {
    const result = resolveOwnerKycStateFromData({
      app: {
        status: 'CHANGES_REQUESTED',
        submitted_at: '2026-10-19T08:00:00Z',
        reviewed_at: '2026-10-19T14:30:00Z',
        admin_notes: 'Please upload a clearer image of your Aadhaar card front.',
        rejection_reason: null,
      },
      draft: null,
      payoutMethod: { upi_id: 'owner@icici' },
      profileKycStatus: 'CHANGES_REQUESTED',
    });

    expect(result.state).toBe('changes_requested');
    expect(result.adminNote).toBe('Please upload a clearer image of your Aadhaar card front.');
    expect(result.reviewedAt).toBe('2026-10-19T14:30:00Z');
  });

  it('resolves "approved" when status is APPROVED', () => {
    const result = resolveOwnerKycStateFromData({
      app: {
        status: 'APPROVED',
        submitted_at: '2026-10-15T09:00:00Z',
        reviewed_at: '2026-10-16T11:00:00Z',
        admin_notes: null,
        rejection_reason: null,
      },
      draft: null,
      payoutMethod: { upi_id: 'progear@ybl' },
      profileKycStatus: 'APPROVED',
    });

    expect(result.state).toBe('approved');
    expect(result.reviewedAt).toBe('2026-10-16T11:00:00Z');
    expect(result.hasUpi).toBe(true);
  });

  it('resolves "approved" if profileKycStatus is APPROVED even without an application row', () => {
    const result = resolveOwnerKycStateFromData({
      app: null,
      draft: null,
      payoutMethod: null,
      profileKycStatus: 'APPROVED',
    });

    expect(result.state).toBe('approved');
  });

  it('resolves "rejected" and exposes rejection reason', () => {
    const result = resolveOwnerKycStateFromData({
      app: {
        status: 'REJECTED',
        submitted_at: '2026-10-12T09:00:00Z',
        reviewed_at: '2026-10-13T10:00:00Z',
        admin_notes: null,
        rejection_reason: 'Store phone number cannot be verified with business credentials.',
      },
      draft: null,
      payoutMethod: null,
      profileKycStatus: 'REJECTED',
    });

    expect(result.state).toBe('rejected');
    expect(result.adminNote).toBe('Store phone number cannot be verified with business credentials.');
  });
});
