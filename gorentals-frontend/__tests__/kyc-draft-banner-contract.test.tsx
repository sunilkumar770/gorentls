import React from 'react';
import { describe, it, expect, vi } from 'vitest';
import { render, screen, fireEvent } from '@testing-library/react';
import { KycStatusBanner } from '@/components/dashboard/KycStatusBanner';

// Intentionally do NOT mock KycStatusBanner, resolveKycBannerTitle, or resolveKycResumeHref.
// All expected titles, labels, and hrefs are independent literals rather than production constants.

describe('KycStatusBanner draft and lifecycle contract', () => {
  it('A: maps draft currentStep=0 to step 1 of 4 and /dashboard/kyc', () => {
    render(<KycStatusBanner state="draft" currentStep={0} />);

    expect(
      screen.getByRole('complementary', { name: 'KYC draft in progress banner' })
    ).not.toBeNull();
    expect(
      screen.getByRole('heading', { level: 3, name: 'KYC step 1 of 4 saved' })
    ).not.toBeNull();

    const resumeLink = screen.getByRole('link', { name: /Continue KYC/i });
    expect(resumeLink.getAttribute('href')).toBe('/dashboard/kyc');
  });

  it('B: maps draft currentStep=1 to step 2 of 4 and /dashboard/kyc/gst', () => {
    render(<KycStatusBanner state="draft" currentStep={1} />);

    expect(
      screen.getByRole('heading', { level: 3, name: 'KYC step 2 of 4 saved' })
    ).not.toBeNull();

    const resumeLink = screen.getByRole('link', { name: /Continue KYC/i });
    expect(resumeLink.getAttribute('href')).toBe('/dashboard/kyc/gst');
  });

  it('C: maps draft currentStep=2 to step 3 of 4 and /dashboard/kyc/payout', () => {
    render(<KycStatusBanner state="draft" currentStep={2} />);

    expect(
      screen.getByRole('heading', { level: 3, name: 'KYC step 3 of 4 saved' })
    ).not.toBeNull();

    const resumeLink = screen.getByRole('link', { name: /Continue KYC/i });
    expect(resumeLink.getAttribute('href')).toBe('/dashboard/kyc/payout');
  });

  it('D: maps draft currentStep=3 to step 4 of 4 and /dashboard/kyc/review', () => {
    render(<KycStatusBanner state="draft" currentStep={3} />);

    expect(
      screen.getByRole('heading', { level: 3, name: 'KYC step 4 of 4 saved' })
    ).not.toBeNull();

    const resumeLink = screen.getByRole('link', { name: /Continue KYC/i });
    expect(resumeLink.getAttribute('href')).toBe('/dashboard/kyc/review');
  });

  it.each([
    { currentStep: 0, expectedTitle: 'KYC step 1 of 4 saved', expectedHref: '/dashboard/kyc' },
    { currentStep: 1, expectedTitle: 'KYC step 2 of 4 saved', expectedHref: '/dashboard/kyc/gst' },
    { currentStep: 2, expectedTitle: 'KYC step 3 of 4 saved', expectedHref: '/dashboard/kyc/payout' },
    { currentStep: 3, expectedTitle: 'KYC step 4 of 4 saved', expectedHref: '/dashboard/kyc/review' },
  ])(
    'E: exposes accessible Continue KYC resume link with exact href $expectedHref for currentStep=$currentStep',
    ({ currentStep, expectedTitle, expectedHref }) => {
      render(<KycStatusBanner state="draft" currentStep={currentStep} />);

      const banner = screen.getByRole('complementary', { name: 'KYC draft in progress banner' });
      expect(banner.getAttribute('aria-live')).toBe('polite');
      expect(screen.getByRole('heading', { level: 3, name: expectedTitle })).not.toBeNull();

      const resumeLink = screen.getByRole('link', { name: /Continue KYC/i });
      expect(resumeLink.getAttribute('href')).toBe(expectedHref);
    }
  );

  it('F: defaults missing currentStep to step 1 of 4 and /dashboard/kyc', () => {
    render(<KycStatusBanner state="draft" />);

    expect(
      screen.getByRole('heading', { level: 3, name: 'KYC step 1 of 4 saved' })
    ).not.toBeNull();

    const resumeLink = screen.getByRole('link', { name: /Continue KYC/i });
    expect(resumeLink.getAttribute('href')).toBe('/dashboard/kyc');
  });

  it.each([
    { currentStep: -1, expectedTitle: 'KYC step 1 of 4 saved', expectedHref: '/dashboard/kyc' },
    { currentStep: -10, expectedTitle: 'KYC step 1 of 4 saved', expectedHref: '/dashboard/kyc' },
    { currentStep: 4, expectedTitle: 'KYC step 4 of 4 saved', expectedHref: '/dashboard/kyc/review' },
    { currentStep: 99, expectedTitle: 'KYC step 4 of 4 saved', expectedHref: '/dashboard/kyc/review' },
  ])(
    'G: clamps out-of-range currentStep=$currentStep to "$expectedTitle" and $expectedHref',
    ({ currentStep, expectedTitle, expectedHref }) => {
      render(<KycStatusBanner state="draft" currentStep={currentStep} />);

      expect(screen.getByRole('heading', { level: 3, name: expectedTitle })).not.toBeNull();

      const resumeLink = screen.getByRole('link', { name: /Continue KYC/i });
      expect(resumeLink.getAttribute('href')).toBe(expectedHref);
    }
  );

  describe('H: non-draft lifecycle states', () => {
    it('renders approved state with verified payout CTA and dismiss handler', () => {
      const onDismiss = vi.fn();
      render(
        <KycStatusBanner state="approved" hasVerifiedPayout={true} onDismiss={onDismiss} />
      );

      expect(
        screen.getByRole('complementary', { name: 'KYC verified confirmation banner' })
      ).not.toBeNull();
      expect(
        screen.getByRole('heading', { level: 3, name: 'Store KYC Verified & Active' })
      ).not.toBeNull();

      const profileLink = screen.getByRole('link', { name: 'View store profile' });
      expect(profileLink.getAttribute('href')).toBe('/owner/profile');

      fireEvent.click(screen.getByRole('button', { name: 'Dismiss banner' }));
      expect(onDismiss).toHaveBeenCalledTimes(1);
      expect(
        screen.queryByRole('complementary', { name: 'KYC verified confirmation banner' })
      ).toBeNull();
    });

    it('renders approved state without verified payout directing owner to /dashboard/payouts', () => {
      render(<KycStatusBanner state="approved" hasVerifiedPayout={false} />);

      expect(
        screen.getByRole('heading', {
          level: 3,
          name: 'Store KYC Verified — Add Payout Method to Receive Earnings',
        })
      ).not.toBeNull();

      const payoutLink = screen.getByRole('link', { name: 'Set up Payouts' });
      expect(payoutLink.getAttribute('href')).toBe('/dashboard/payouts');
    });

    it('renders submitted state with review link, IST submission date, and timeline steps', () => {
      render(
        <KycStatusBanner state="submitted" submittedAt="2026-06-15T10:00:00.000Z" />
      );

      expect(
        screen.getByRole('complementary', { name: 'KYC submission under review banner' })
      ).not.toBeNull();
      expect(
        screen.getByRole('heading', { level: 3, name: 'Store KYC Under Review' })
      ).not.toBeNull();

      const reviewLink = screen.getByRole('link', { name: /View submission/i });
      expect(reviewLink.getAttribute('href')).toBe('/dashboard/kyc/review');

      expect(screen.getByText(/Submitted on .*15 Jun 2026/i)).not.toBeNull();
      expect(screen.getByText('Submitted')).not.toBeNull();
      expect(screen.getByText('Under review', { selector: 'span.text-xs' })).not.toBeNull();
      expect(screen.getByText('Decision')).not.toBeNull();
      expect(screen.getByText('Payouts active')).not.toBeNull();
    });

    it('renders rejected state with adminNote and support mailto link', () => {
      render(
        <KycStatusBanner
          state="rejected"
          adminNote="Submitted document image is unreadable."
        />
      );

      expect(
        screen.getByRole('complementary', { name: 'KYC application rejected alert banner' })
      ).not.toBeNull();
      expect(
        screen.getByRole('heading', { level: 3, name: 'Store KYC Application Declined' })
      ).not.toBeNull();
      expect(screen.getByText(/Submitted document image is unreadable\./)).not.toBeNull();

      const supportLink = screen.getByRole('link', { name: 'Contact support' });
      expect(supportLink.getAttribute('href')).toBe(
        'mailto:support@gorentls.com?subject=KYC%20Verification%20Appeal'
      );
    });

    it('renders rejected state fallback reason when adminNote is omitted', () => {
      render(<KycStatusBanner state="rejected" />);

      expect(
        screen.getByText(
          /Your verification could not be completed with the submitted documentation\./
        )
      ).not.toBeNull();
    });
  });
});
