import React from 'react';
import { describe, it, expect, vi, afterEach } from 'vitest';
import { render, screen, fireEvent, cleanup } from '@testing-library/react';
import { KycStatusBanner } from '@/components/dashboard/KycStatusBanner';

describe('KycStatusBanner Component', () => {
  afterEach(() => {
    cleanup();
  });

  it('renders "not_started" state with "Start KYC" CTA', () => {
    render(
      <KycStatusBanner
        state="not_started"
        currentStep={0}
        submittedAt={null}
        reviewedAt={null}
        adminNote={null}
        hasUpi={false}
      />
    );

    expect(screen.getByText(/Complete Store KYC Verification/i)).toBeDefined();
    const cta = screen.getByRole('link', { name: /Start KYC/i });
    expect(cta).toBeDefined();
    expect(cta.getAttribute('href')).toBe('/dashboard/kyc');
  });

  it('renders "draft" state with step counter and "Continue KYC" CTA', () => {
    render(
      <KycStatusBanner
        state="draft"
        currentStep={2}
        submittedAt={null}
        reviewedAt={null}
        adminNote={null}
        hasUpi={false}
      />
    );

    expect(screen.getByText(/KYC step 2 of 3 saved/i)).toBeDefined();
    const cta = screen.getByRole('link', { name: /Continue KYC/i });
    expect(cta).toBeDefined();
  });

  it('renders "submitted" state with formatted date and 4-dot timeline', () => {
    const testDate = '2026-10-20T10:00:00.000Z';
    render(
      <KycStatusBanner
        state="submitted"
        currentStep={3}
        submittedAt={testDate}
        reviewedAt={null}
        adminNote={null}
        hasUpi={false}
      />
    );

    expect(screen.getByText(/Store KYC Under Review/i)).toBeDefined();
    expect(screen.getByText(/Submitted on/i)).toBeDefined();
    // 4-dot timeline checks
    expect(screen.getByText('Submitted')).toBeDefined();
    expect(screen.getAllByText('Under review').length).toBeGreaterThanOrEqual(2);
    expect(screen.getByText('Decision')).toBeDefined();
    expect(screen.getByText('Payouts active')).toBeDefined();

    const cta = screen.getByRole('link', { name: /View submission/i });
    expect(cta.getAttribute('href')).toBe('/dashboard/kyc/review');
  });

  it('renders "changes_requested" state with admin note and "Fix and resubmit" CTA', () => {
    const adminNote = 'Please upload a clearer image of your business board or GST certificate.';
    render(
      <KycStatusBanner
        state="changes_requested"
        currentStep={2}
        submittedAt={'2026-10-19T08:00:00Z'}
        reviewedAt={'2026-10-19T14:00:00Z'}
        adminNote={adminNote}
        hasUpi={true}
      />
    );

    expect(screen.getByText(/Changes Requested on KYC/i)).toBeDefined();
    expect(screen.getByText(new RegExp(adminNote, 'i'))).toBeDefined();
    const cta = screen.getByRole('link', { name: /Fix and resubmit/i });
    expect(cta.getAttribute('href')).toBe('/dashboard/kyc');
  });

  it('renders "approved" state and is dismissible', () => {
    const onDismiss = vi.fn();
    render(
      <KycStatusBanner
        state="approved"
        currentStep={3}
        submittedAt={null}
        reviewedAt={'2026-10-18T12:00:00Z'}
        adminNote={null}
        hasUpi={true}
        onDismiss={onDismiss}
      />
    );

    expect(screen.getByText(/Store KYC Verified & Active/i)).toBeDefined();
    const dismissBtn = screen.getByRole('button', { name: /Dismiss banner/i });
    fireEvent.click(dismissBtn);
    expect(onDismiss).toHaveBeenCalledTimes(1);
  });

  it('renders "rejected" state with reason and "Contact support" CTA', () => {
    const reason = 'Invalid Aadhaar identity verification.';
    render(
      <KycStatusBanner
        state="rejected"
        currentStep={3}
        submittedAt={null}
        reviewedAt={'2026-10-18T12:00:00Z'}
        adminNote={reason}
        hasUpi={false}
      />
    );

    expect(screen.getByText(/Store KYC Application Declined/i)).toBeDefined();
    expect(screen.getByText(new RegExp(reason, 'i'))).toBeDefined();
    const cta = screen.getByRole('link', { name: /Contact support/i });
    expect(cta.getAttribute('href')).toContain('mailto:support@gorentls.com');
  });
});
