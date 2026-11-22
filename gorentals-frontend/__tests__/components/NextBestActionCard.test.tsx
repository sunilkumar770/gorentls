import React from 'react';
import { describe, it, expect, afterEach } from 'vitest';
import { render, screen, cleanup } from '@testing-library/react';
import { NextBestActionCard } from '@/components/dashboard/NextBestActionCard';

describe('NextBestActionCard Component', () => {
  afterEach(() => {
    cleanup();
  });

  it('renders "Urgent" action when KYC changes are requested', () => {
    render(<NextBestActionCard kycState="changes_requested" listingCount={2} />);

    expect(screen.getByText('Urgent')).toBeDefined();
    expect(screen.getByText('Fix KYC Revisions')).toBeDefined();
    const cta = screen.getByRole('link', { name: /Fix & Resubmit/i });
    expect(cta.getAttribute('href')).toBe('/dashboard/kyc');
  });

  it('renders "Next Step" action when KYC draft is in progress', () => {
    render(<NextBestActionCard kycState="draft" listingCount={0} />);

    expect(screen.getByText('Next Step')).toBeDefined();
    expect(screen.getByText('Complete Your KYC Draft')).toBeDefined();
    const cta = screen.getByRole('link', { name: /Continue KYC/i });
    expect(cta.getAttribute('href')).toBe('/dashboard/kyc');
  });

  it('renders "Recommended" action when KYC is not started', () => {
    render(<NextBestActionCard kycState="not_started" listingCount={0} />);

    expect(screen.getByText('Recommended')).toBeDefined();
    expect(screen.getByText('Verify Your Fleet (KYC)')).toBeDefined();
    const cta = screen.getByRole('link', { name: /Start KYC Now/i });
    expect(cta.getAttribute('href')).toBe('/dashboard/kyc');
  });

  it('renders "Recommended While In Review" action when KYC is submitted and listings count is 0', () => {
    render(<NextBestActionCard kycState="submitted" listingCount={0} />);

    expect(screen.getByText('Recommended While In Review')).toBeDefined();
    expect(screen.getByText('Create Your Vehicle Listing Drafts')).toBeDefined();
    const cta = screen.getByRole('link', { name: /Create Listing Draft/i });
    expect(cta.getAttribute('href')).toBe('/create-listing');
  });

  it('renders "Store Operational" when KYC is approved and listings exist', () => {
    render(<NextBestActionCard kycState="approved" listingCount={3} />);

    expect(screen.getByText('All Caught Up')).toBeDefined();
    expect(screen.getByText('Store Operational')).toBeDefined();
    const cta = screen.getByRole('link', { name: /View Live Listings/i });
    expect(cta.getAttribute('href')).toBe('/dashboard/listings');
  });
});
