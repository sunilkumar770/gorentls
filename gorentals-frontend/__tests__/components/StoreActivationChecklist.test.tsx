import React from 'react';
import { describe, it, expect, afterEach } from 'vitest';
import { render, screen, cleanup } from '@testing-library/react';
import { StoreActivationChecklist } from '@/components/dashboard/StoreActivationChecklist';

describe('StoreActivationChecklist Component', () => {
  afterEach(() => {
    cleanup();
  });

  it('renders "0 of 4 done, 1 in review" when KYC is submitted', () => {
    render(
      <StoreActivationChecklist
        kycState="submitted"
        kycStep={3}
        listingCount={0}
        hasUpi={false}
      />
    );

    // Header counter check
    expect(screen.getByText('0 of 4 done, 1 in review')).toBeDefined();
    // KYC item chip check
    expect(screen.getByText('In review (50%)')).toBeDefined();
    // Payout item chip check
    expect(screen.getByText('Payout method')).toBeDefined();
  });

  it('renders "1 of 4 done, 1 in review" when KYC is submitted and UPI is configured', () => {
    render(
      <StoreActivationChecklist
        kycState="submitted"
        kycStep={3}
        listingCount={0}
        hasUpi={true}
        payoutUpiId="owner@okaxis"
      />
    );

    expect(screen.getByText('1 of 4 done, 1 in review')).toBeDefined();
  });

  it('renders "Needs action" chip and "Fix now" CTA when KYC changes are requested', () => {
    render(
      <StoreActivationChecklist
        kycState="changes_requested"
        kycStep={2}
        listingCount={1}
        hasUpi={true}
      />
    );

    expect(screen.getByText('Needs action')).toBeDefined();
    const fixBtn = screen.getByRole('link', { name: /Fix now/i });
    expect(fixBtn).toBeDefined();
  });

  it('computes 50% credit for in_review items in progress bar calculation', () => {
    // 1 item done (Payout: 100%), 1 item in_review (KYC: 50%), 2 todo (0%)
    // Total progress = (1 + 0.5) / 4 = 37.5% -> rounds to 38%
    const { container } = render(
      <StoreActivationChecklist
        kycState="submitted"
        kycStep={3}
        listingCount={0}
        hasUpi={true}
      />
    );

    const progressBar = container.querySelector('[role="progressbar"]');
    expect(progressBar).toBeDefined();
    expect(progressBar?.getAttribute('aria-valuenow')).toBe('38');
  });

  it('auto-completes Payout method step when hasUpi is true and shows edit link', () => {
    render(
      <StoreActivationChecklist
        kycState="not_started"
        kycStep={0}
        listingCount={0}
        hasUpi={true}
        payoutUpiId="store@upi"
      />
    );

    expect(screen.getByText(/Primary UPI linked: store@upi/i)).toBeDefined();
    const editBtn = screen.getByRole('link', { name: /Edit UPI/i });
    expect(editBtn.getAttribute('href')).toBe('/dashboard/kyc/payout');
  });
});
