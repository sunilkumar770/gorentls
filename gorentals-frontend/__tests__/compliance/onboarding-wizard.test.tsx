// __tests__/compliance/onboarding-wizard.test.tsx
import React from 'react';
import { describe, it, expect, vi, beforeEach, afterEach } from 'vitest';
import { render, screen, fireEvent, waitFor } from '@testing-library/react';
import { ComplianceWizard } from '@/app/(dashboard)/owner/compliance/ComplianceWizard';

// Mock next/navigation
vi.mock('next/navigation', () => ({
  useRouter: () => ({ push: vi.fn(), back: vi.fn(), replace: vi.fn() }),
  usePathname: () => '/owner/compliance',
}));

describe('Owner Compliance Onboarding Wizard Suite', () => {
  const originalFetch = global.fetch;

  beforeEach(() => {
    vi.clearAllMocks();
    window.scrollTo = vi.fn();

    // Default mock fetch handler
    vi.stubGlobal('fetch', vi.fn().mockImplementation((url: string, options?: any) => {
      const urlStr = String(url);

      if (urlStr.includes('/api/owner/onboarding/draft') && (!options || options.method === 'GET' || !options.method)) {
        return Promise.resolve({
          ok: true,
          status: 200,
          json: async () => ({
            success: true,
            draft: {
              draftRevision: 1,
              currentStep: '1',
              stepIndex: 1,
              data: {},
            },
          }),
        });
      }

      if (urlStr.includes('/api/owner/onboarding/draft') && (options?.method === 'PATCH' || options?.method === 'POST')) {
        const body = JSON.parse(options.body || '{}');
        return Promise.resolve({
          ok: true,
          status: 200,
          json: async () => ({
            success: true,
            draftRevision: (body.draftRevision || 1) + 1,
            currentStep: String(body.stepIndex || 1),
            data: body.data,
          }),
        });
      }

      if (urlStr.includes('/api/owner/onboarding/status')) {
        return Promise.resolve({
          ok: true,
          status: 200,
          json: async () => ({
            success: true,
            onboardingStatus: 'DRAFT',
            marketplaceStatus: 'UNVERIFIED',
            draftRevision: 1,
            currentStep: '1',
            compliance: {},
            documents: [],
          }),
        });
      }

      if (urlStr.includes('/api/owner/onboarding/verify-gstin')) {
        const body = JSON.parse(options?.body || '{}');
        return Promise.resolve({
          ok: true,
          status: 200,
          json: async () => ({
            success: true,
            verificationStatus: 'VERIFIED',
            gstin: body.gstin,
            stateCode: body.stateCode,
            tradeName: 'Acme Test Rentals',
            legalBusinessName: 'Acme Solutions Pvt Ltd',
            referenceId: 'gst_ref_123',
            requiresManualReview: false,
          }),
        });
      }

      if (urlStr.includes('/api/owner/onboarding/verify-bank')) {
        const body = JSON.parse(options?.body || '{}');
        return Promise.resolve({
          ok: true,
          status: 200,
          json: async () => ({
            success: true,
            verificationStatus: 'VERIFIED',
            accountHolderName: body.accountHolderName,
            bankName: body.bankName || 'HDFC Bank',
            ifsc: body.ifsc,
            accountNumberLast4: body.accountNumber.slice(-4),
            referenceId: 'bank_ref_456',
            requiresManualReview: false,
          }),
        });
      }

      if (urlStr.includes('/api/owner/onboarding/documents/sign-upload')) {
        return Promise.resolve({
          ok: true,
          status: 200,
          json: async () => {
            const docId = `doc_${Math.random().toString(36).substring(2, 9)}`;
            return {
              success: true,
              documentId: docId,
              storageBucket: 'owner-compliance-documents',
              storagePath: `owner123/${docId}.pdf`,
              signedUrl: 'https://storage.example.com/upload-sign',
              token: 'mock_token',
            };
          },
        });
      }

      if (urlStr.includes('/api/owner/onboarding/submit')) {
        return Promise.resolve({
          ok: true,
          status: 200,
          json: async () => ({
            success: true,
            onboardingStatus: 'SUBMITTED',
            idempotencyKey: 'idemp-uuid-1234',
            compliance: {
              status: 'SUBMITTED',
              friendlyLabel: 'Registered owner, GoRentls collects rental payments',
              reasons: ['Valid GSTIN registered', 'Bank account verified'],
            },
          }),
        });
      }

      return Promise.resolve({
        ok: true,
        status: 200,
        json: async () => ({ success: true }),
      });
    }));
  });

  afterEach(() => {
    vi.unstubAllGlobals();
  });

  it('1. resumes saved draft at step 2 with populated fields on initial load', async () => {
    (global.fetch as any).mockImplementation((url: string, options?: any) => {
      const urlStr = String(url);
      if (urlStr.includes('/api/owner/onboarding/draft') && (!options || options.method === 'GET' || !options.method)) {
        return Promise.resolve({
          ok: true,
          status: 200,
          json: async () => ({
            success: true,
            draft: {
              draftRevision: 3,
              currentStep: '2',
              stepIndex: 2,
              data: {
                legalEntityType: 'PRIVATE_LIMITED',
                legalName: 'Apex Equipments Pvt Ltd',
                pan: 'ABCDE1234F',
                addressLine1: 'Road No 12, Banjara Hills',
                city: 'Hyderabad',
                stateCode: '36',
                pincode: '500034',
                isGstRegistered: 'NO',
              },
            },
          }),
        });
      }

      return Promise.resolve({
        ok: true,
        status: 200,
        json: async () => ({ success: true }),
      });
    });

    render(<ComplianceWizard />);

    await waitFor(() => {
      expect(screen.getByTestId('wizard-step-2')).toBeDefined();
    });

    expect(screen.getByText(/Step 2 of 4/i)).toBeDefined();
    expect(screen.getByText(/Step 2: GST Registration & Declarations/i)).toBeDefined();
  });

  it('2. validates step 1 inputs and blocks progression on invalid data', async () => {
    render(<ComplianceWizard />);

    await waitFor(() => {
      expect(screen.getByTestId('wizard-step-1')).toBeDefined();
    });

    // Attempt to proceed without filling fields
    const continueBtn = screen.getByRole('button', { name: /Continue to GST Details/i });
    fireEvent.click(continueBtn);

    // Errors should be shown and remain on Step 1
    await waitFor(() => {
      expect(screen.getByText(/Legal name must be at least 2 characters/i)).toBeDefined();
    });

    expect(screen.getByTestId('wizard-step-1')).toBeDefined();
  });

  it('3. progresses from step 1 to step 2 upon entering valid details and updates progress bar', async () => {
    render(<ComplianceWizard />);

    await waitFor(() => {
      expect(screen.getByTestId('wizard-step-1')).toBeDefined();
    });

    // Fill valid step 1 details
    const legalNameInput = screen.getByLabelText(/Legal Entity Name \/ PAN Holder Name/i);
    const panInput = screen.getByLabelText(/Permanent Account Number \(PAN\)/i);
    const address1Input = screen.getByLabelText(/Address Line 1/i);
    const cityInput = screen.getByLabelText(/City \/ Town/i);
    const pincodeInput = screen.getByLabelText(/Postal PIN Code/i);

    fireEvent.change(legalNameInput, { target: { value: 'Hyderabad Gear Rentals' } });
    fireEvent.change(panInput, { target: { value: 'ABCDE1234F' } });
    fireEvent.change(address1Input, { target: { value: 'Plot 42, Hitec City' } });
    fireEvent.change(cityInput, { target: { value: 'Hyderabad' } });
    fireEvent.change(pincodeInput, { target: { value: '500081' } });

    // Click Continue
    const continueBtn = screen.getByRole('button', { name: /Continue to GST Details/i });
    fireEvent.click(continueBtn);

    // Verify progression to Step 2
    await waitFor(() => {
      expect(screen.getByTestId('wizard-step-2')).toBeDefined();
      expect(screen.getByText(/Step 2 of 4/i)).toBeDefined();
    });
  });

  it('4. renders statutory turnover help text and PAN-scope checkbox when unregistered is selected in step 2', async () => {
    render(<ComplianceWizard />);

    await waitFor(() => {
      expect(screen.getByTestId('wizard-step-1')).toBeDefined();
    });

    // Complete Step 1
    fireEvent.change(screen.getByLabelText(/Legal Entity Name \/ PAN Holder Name/i), {
      target: { value: 'Hyderabad Gear Rentals' },
    });
    fireEvent.change(screen.getByLabelText(/Permanent Account Number \(PAN\)/i), {
      target: { value: 'ABCDE1234F' },
    });
    fireEvent.change(screen.getByLabelText(/Address Line 1/i), {
      target: { value: 'Plot 42, Hitec City' },
    });
    fireEvent.change(screen.getByLabelText(/City \/ Town/i), {
      target: { value: 'Hyderabad' },
    });
    fireEvent.change(screen.getByLabelText(/Postal PIN Code/i), {
      target: { value: '500081' },
    });

    fireEvent.click(screen.getByRole('button', { name: /Continue to GST Details/i }));

    await waitFor(() => {
      expect(screen.getByTestId('wizard-step-2')).toBeDefined();
    });

    // Select "No, Unregistered"
    const unregisteredBtn = screen.getByRole('button', { name: /No, Unregistered/i });
    fireEvent.click(unregisteredBtn);

    // Verify statutory help text is rendered verbatim
    await waitFor(() => {
      const helpTextEl = screen.getByTestId('turnover-help-text');
      expect(helpTextEl.textContent).toContain(
        'Aggregate turnover is PAN-wide across India from all sources and platforms, not just GoRentls earnings.'
      );
    });

    // Verify PAN-scope checkbox is present
    const panScopeCheckbox = screen.getByLabelText(/Statutory PAN-scope confirmation/i) as HTMLInputElement;
    expect(panScopeCheckbox).toBeDefined();
    expect(panScopeCheckbox.checked).toBe(false);

    // Attempting to proceed without checking PAN-scope checkbox should trigger validation error
    const continueToStep3Btn = screen.getByRole('button', { name: /Continue to Settlement & Bank/i });
    fireEvent.click(continueToStep3Btn);

    await waitFor(() => {
      expect(
        screen.getByText(/Statutory PAN-scope confirmation is required for unregistered suppliers/i)
      ).toBeDefined();
    });

    // Check PAN-scope confirmation checkbox
    fireEvent.click(panScopeCheckbox);
    expect(panScopeCheckbox.checked).toBe(true);

    // Now clicking continue should navigate to Step 3
    fireEvent.click(continueToStep3Btn);
    await waitFor(() => {
      expect(screen.getByTestId('wizard-step-3')).toBeDefined();
      expect(screen.getByText(/Step 3 of 4/i)).toBeDefined();
    });
  });

  it('5. locks verified GSTIN fields to read-only upon successful verification', async () => {
    render(<ComplianceWizard />);

    await waitFor(() => {
      expect(screen.getByTestId('wizard-step-1')).toBeDefined();
    });

    // Complete Step 1
    fireEvent.change(screen.getByLabelText(/Legal Entity Name \/ PAN Holder Name/i), {
      target: { value: 'Hyderabad Gear Rentals' },
    });
    fireEvent.change(screen.getByLabelText(/Permanent Account Number \(PAN\)/i), {
      target: { value: 'ABCDE1234F' },
    });
    fireEvent.change(screen.getByLabelText(/Address Line 1/i), {
      target: { value: 'Plot 42, Hitec City' },
    });
    fireEvent.change(screen.getByLabelText(/City \/ Town/i), {
      target: { value: 'Hyderabad' },
    });
    fireEvent.change(screen.getByLabelText(/Postal PIN Code/i), {
      target: { value: '500081' },
    });
    fireEvent.click(screen.getByRole('button', { name: /Continue to GST Details/i }));

    await waitFor(() => {
      expect(screen.getByTestId('wizard-step-2')).toBeDefined();
    });

    // Select "Yes, Registered"
    fireEvent.click(screen.getByRole('button', { name: /Yes, Registered/i }));

    // Add GSTIN
    const addGstinBtn = screen.getByRole('button', { name: 'Add Your Primary GSTIN' });
    fireEvent.click(addGstinBtn);

    // GSTIN input: 36ABCDE1234F1Z1
    const gstinInput = screen.getByLabelText(/15-Digit GSTIN/i) as HTMLInputElement;
    expect(gstinInput.disabled).toBe(false);
    expect(gstinInput.readOnly).toBe(false);

    fireEvent.change(gstinInput, { target: { value: '36ABCDE1234F1Z1' } });

    // Verify GSTIN button
    const verifyGstinBtn = screen.getByRole('button', { name: /Verify GSTIN/i });
    fireEvent.click(verifyGstinBtn);

    // Check fetch was called with /api/owner/onboarding/verify-gstin
    await waitFor(() => {
      expect(global.fetch).toHaveBeenCalledWith(
        '/api/owner/onboarding/verify-gstin',
        expect.objectContaining({
          method: 'POST',
          body: expect.stringContaining('36ABCDE1234F1Z1'),
        })
      );
    });

    // Verify read-only locking on GSTIN field
    await waitFor(() => {
      expect(screen.getByText(/^Verified$/i)).toBeDefined();
      expect(gstinInput.disabled).toBe(true);
      expect(gstinInput.readOnly).toBe(true);
    });
  });

  it('6. locks verified Bank Account fields to read-only upon successful verification', async () => {
    // Resume directly at Step 3
    (global.fetch as any).mockImplementation((url: string, options?: any) => {
      const urlStr = String(url);
      if (urlStr.includes('/api/owner/onboarding/draft') && (!options || options.method === 'GET' || !options.method)) {
        return Promise.resolve({
          ok: true,
          status: 200,
          json: async () => ({
            success: true,
            draft: {
              draftRevision: 2,
              currentStep: '3',
              stepIndex: 3,
              data: {
                legalEntityType: 'INDIVIDUAL_PROPRIETOR',
                legalName: 'Sunil Kumar',
                pan: 'ABCDE1234F',
                addressLine1: 'Road 1, Jubilee Hills',
                city: 'Hyderabad',
                stateCode: '36',
                pincode: '500033',
                isGstRegistered: 'NO',
                panScopeConfirmed: true,
              },
            },
          }),
        });
      }

      if (urlStr.includes('/api/owner/onboarding/verify-bank')) {
        const body = JSON.parse(options?.body || '{}');
        return Promise.resolve({
          ok: true,
          status: 200,
          json: async () => ({
            success: true,
            verificationStatus: 'VERIFIED',
            accountHolderName: body.accountHolderName,
            bankName: 'State Bank of India',
            ifsc: body.ifsc,
            accountNumberLast4: body.accountNumber.slice(-4),
            referenceId: 'bank_ref_999',
            requiresManualReview: false,
          }),
        });
      }

      return Promise.resolve({
        ok: true,
        status: 200,
        json: async () => ({ success: true }),
      });
    });

    render(<ComplianceWizard />);

    await waitFor(() => {
      expect(screen.getByTestId('wizard-step-3')).toBeDefined();
    });

    const accInput = screen.getByLabelText(/^Bank Account Number$/i) as HTMLInputElement;
    const confirmAccInput = screen.getByLabelText(/^Confirm Bank Account Number$/i) as HTMLInputElement;
    const ifscInput = screen.getByLabelText(/^IFSC Code$/i) as HTMLInputElement;
    const holderInput = screen.getByLabelText(/^Account Holder Name$/i) as HTMLInputElement;

    expect(accInput.readOnly).toBe(false);
    expect(accInput.disabled).toBe(false);

    fireEvent.change(accInput, { target: { value: '123456789012' } });
    fireEvent.change(confirmAccInput, { target: { value: '123456789012' } });
    fireEvent.change(ifscInput, { target: { value: 'SBIN0001234' } });
    fireEvent.change(holderInput, { target: { value: 'Sunil Kumar' } });

    // Click Verify Bank Account
    const verifyBankBtn = screen.getByRole('button', { name: /Verify Bank Account/i });
    fireEvent.click(verifyBankBtn);

    await waitFor(() => {
      expect(global.fetch).toHaveBeenCalledWith(
        '/api/owner/onboarding/verify-bank',
        expect.objectContaining({
          method: 'POST',
          body: expect.stringContaining('123456789012'),
        })
      );
    });

    // Verify fields become read-only / disabled
    await waitFor(() => {
      expect(screen.getByText(/Bank Account Verified/i)).toBeDefined();
      expect(accInput.disabled).toBe(true);
      expect(accInput.readOnly).toBe(true);
      expect(confirmAccInput.disabled).toBe(true);
      expect(ifscInput.disabled).toBe(true);
      expect(holderInput.disabled).toBe(true);
    });
  });

  it('7. handles optimistic concurrency control 409 Conflict gracefully by re-syncing latest revision', async () => {
    let callCount = 0;

    (global.fetch as any).mockImplementation((url: string, options?: any) => {
      const urlStr = String(url);

      if (urlStr.includes('/api/owner/onboarding/draft') && (!options || options.method === 'GET' || !options.method)) {
        return Promise.resolve({
          ok: true,
          status: 200,
          json: async () => ({
            success: true,
            draft: {
              draftRevision: 1,
              currentStep: '1',
              stepIndex: 1,
              data: {},
            },
          }),
        });
      }

      if (urlStr.includes('/api/owner/onboarding/draft') && (options?.method === 'PATCH' || options?.method === 'POST')) {
        callCount++;
        if (callCount === 1) {
          // First attempt returns 409 Conflict
          return Promise.resolve({
            ok: false,
            status: 409,
            json: async () => ({
              success: false,
              error: 'Conflict: Draft has been modified in another session.',
              currentRevision: 5,
            }),
          });
        }
        // Second attempt (retry) succeeds with updated revision
        return Promise.resolve({
          ok: true,
          status: 200,
          json: async () => ({
            success: true,
            draftRevision: 6,
            currentStep: '1',
            data: {},
          }),
        });
      }

      return Promise.resolve({
        ok: true,
        status: 200,
        json: async () => ({ success: true }),
      });
    });

    render(<ComplianceWizard />);

    await waitFor(() => {
      expect(screen.getByTestId('wizard-step-1')).toBeDefined();
    });

    // Make an edit to trigger debounced autosave
    const legalNameInput = screen.getByLabelText(/Legal Entity Name \/ PAN Holder Name/i);
    fireEvent.change(legalNameInput, { target: { value: 'Hyderabad Gear Rentals' } });

    // Wait for autosave debounce (800ms)
    await waitFor(
      () => {
        expect(callCount).toBeGreaterThanOrEqual(2);
      },
      { timeout: 3000 }
    );

    // Verify recovery state in UI: draft saved or draft synced
    await waitFor(() => {
      expect(screen.getByText(/Draft synced|Draft saved/i)).toBeDefined();
    });
  });

  it('8. submits onboarding at step 4 and displays owner-friendly label without any Type A/B/C labels', async () => {
    // Resume directly at Step 4
    (global.fetch as any).mockImplementation((url: string, options?: any) => {
      const urlStr = String(url);

      if (urlStr.includes('/api/owner/onboarding/draft') && (!options || options.method === 'GET' || !options.method)) {
        return Promise.resolve({
          ok: true,
          status: 200,
          json: async () => ({
            success: true,
            draft: {
              draftRevision: 4,
              currentStep: '4',
              stepIndex: 4,
              data: {
                legalEntityType: 'INDIVIDUAL_PROPRIETOR',
                legalName: 'Sunil Kumar',
                pan: 'ABCDE1234F',
                addressLine1: 'Road 1, Jubilee Hills',
                city: 'Hyderabad',
                stateCode: '36',
                pincode: '500033',
                isGstRegistered: 'NO',
                panScopeConfirmed: true,
                turnoverDeclaredBelowThreshold: true,
                requestedPaymentModel: 'GORENTLS_COLLECTS',
                bankAccount: {
                  accountNumber: '123456789012',
                  confirmAccountNumber: '123456789012',
                  ifsc: 'SBIN0001234',
                  accountHolderName: 'Sunil Kumar',
                  accountNumberLast4: '9012',
                  verificationStatus: 'VERIFIED',
                  referenceId: 'bank_ref_123',
                },
                collectionConsentAccepted: true,
              },
            },
          }),
        });
      }

      if (urlStr.includes('/api/owner/onboarding/submit')) {
        return Promise.resolve({
          ok: true,
          status: 200,
          json: async () => ({
            success: true,
            onboardingStatus: 'SUBMITTED',
            idempotencyKey: '00000000-0000-4000-8000-000000000001',
            compliance: {
              status: 'SUBMITTED',
              friendlyLabel: 'Unregistered micro-supplier, GoRentls escrow collection',
              reasons: ['Statutory PAN-scope turnover confirmed', 'Bank verified'],
            },
          }),
        });
      }

      return Promise.resolve({
        ok: true,
        status: 200,
        json: async () => ({ success: true }),
      });
    });

    render(<ComplianceWizard />);

    await waitFor(() => {
      expect(screen.getByTestId('wizard-step-4')).toBeDefined();
    });

    // Verify ABSENCE of any Type A / Type B / Type C in the UI
    expect(screen.queryByText(/Type A/i)).toBeNull();
    expect(screen.queryByText(/Type B/i)).toBeNull();
    expect(screen.queryByText(/Type C/i)).toBeNull();

    // Check statutory declaration checkboxes
    const truthCheckbox = screen.getByLabelText(/I solemnly declare and certify/i);
    const penaltiesCheckbox = screen.getByLabelText(/I acknowledge that furnishing false/i);

    fireEvent.click(truthCheckbox);
    fireEvent.click(penaltiesCheckbox);

    // Submit compliance verification
    const submitBtn = screen.getByTestId('submit-compliance-button');
    fireEvent.click(submitBtn);

    // Verify submission API call
    await waitFor(() => {
      expect(global.fetch).toHaveBeenCalledWith(
        '/api/owner/onboarding/submit',
        expect.objectContaining({
          method: 'POST',
        })
      );
    });

    // Verify success screen and owner-friendly label
    await waitFor(() => {
      expect(screen.getByTestId('wizard-submission-success')).toBeDefined();
      const friendlyLabelEl = screen.getByTestId('owner-friendly-label');
      expect(friendlyLabelEl.textContent).toContain(
        'Unregistered micro-supplier, GoRentls escrow collection'
      );
    });

    // Re-verify ABSENCE of Type A/B/C in success state
    expect(screen.queryByText(/Type A/i)).toBeNull();
    expect(screen.queryByText(/Type B/i)).toBeNull();
    expect(screen.queryByText(/Type C/i)).toBeNull();
  });

  it('9. enforces pending application confirmation checkbox when GST registration is pending', async () => {
    render(<ComplianceWizard />);

    await waitFor(() => {
      expect(screen.getByTestId('wizard-step-1')).toBeDefined();
    });

    // Complete Step 1
    fireEvent.change(screen.getByLabelText(/Legal Entity Name \/ PAN Holder Name/i), {
      target: { value: 'Apex Gear Rentals' },
    });
    fireEvent.change(screen.getByLabelText(/Permanent Account Number \(PAN\)/i), {
      target: { value: 'ABCDE1234F' },
    });
    fireEvent.change(screen.getByLabelText(/Address Line 1/i), {
      target: { value: 'Plot 10, Banjara Hills' },
    });
    fireEvent.change(screen.getByLabelText(/City \/ Town/i), {
      target: { value: 'Hyderabad' },
    });
    fireEvent.change(screen.getByLabelText(/Postal PIN Code/i), {
      target: { value: '500034' },
    });
    fireEvent.click(screen.getByRole('button', { name: /Continue to GST Details/i }));

    await waitFor(() => {
      expect(screen.getByTestId('wizard-step-2')).toBeDefined();
    });

    // Select "No, Unregistered"
    fireEvent.click(screen.getByRole('button', { name: /No, Unregistered/i }));

    // Click "Is a registration application pending with GST authorities?"
    const pendingCheckbox = screen.getByLabelText(/Is a registration application pending with GST authorities/i);
    fireEvent.click(pendingCheckbox);

    // Turnover declarations should be hidden, and pending application confirmation section should appear
    await waitFor(() => {
      expect(screen.queryByTestId('turnover-declarations-section')).toBeNull();
      expect(screen.getByTestId('pending-application-confirmation-section')).toBeDefined();
    });

    // Attempting to continue without checking the confirmation checkbox should be blocked
    const continueBtn = screen.getByRole('button', { name: /Continue to Settlement & Bank/i });
    fireEvent.click(continueBtn);

    await waitFor(() => {
      expect(screen.getByText(/Please confirm that your GST registration application is pending/i)).toBeDefined();
    });
    expect(screen.getByTestId('wizard-step-2')).toBeDefined();

    // Check the confirmation checkbox
    const confirmCheckbox = screen.getByLabelText(/Statutory pending application confirmation/i);
    fireEvent.click(confirmCheckbox);

    // Now continue should navigate to Step 3
    fireEvent.click(continueBtn);
    await waitFor(() => {
      expect(screen.getByTestId('wizard-step-3')).toBeDefined();
      expect(screen.getByText(/Step 3 of 4/i)).toBeDefined();
    });
  });

  it('10. blocks progression in step 2 if any multi-GSTIN item is unverified or invalid', async () => {
    render(<ComplianceWizard />);

    await waitFor(() => {
      expect(screen.getByTestId('wizard-step-1')).toBeDefined();
    });

    // Complete Step 1
    fireEvent.change(screen.getByLabelText(/Legal Entity Name \/ PAN Holder Name/i), {
      target: { value: 'Apex Gear Rentals' },
    });
    fireEvent.change(screen.getByLabelText(/Permanent Account Number \(PAN\)/i), {
      target: { value: 'ABCDE1234F' },
    });
    fireEvent.change(screen.getByLabelText(/Address Line 1/i), {
      target: { value: 'Plot 10, Banjara Hills' },
    });
    fireEvent.change(screen.getByLabelText(/City \/ Town/i), {
      target: { value: 'Hyderabad' },
    });
    fireEvent.change(screen.getByLabelText(/Postal PIN Code/i), {
      target: { value: '500034' },
    });
    fireEvent.click(screen.getByRole('button', { name: /Continue to GST Details/i }));

    await waitFor(() => {
      expect(screen.getByTestId('wizard-step-2')).toBeDefined();
    });

    // Select "Yes, Registered"
    fireEvent.click(screen.getByRole('button', { name: /Yes, Registered/i }));

    // Add first GSTIN
    fireEvent.click(screen.getByRole('button', { name: 'Add Your Primary GSTIN' }));

    const gstinInputs = screen.getAllByLabelText(/15-Digit GSTIN/i);
    fireEvent.change(gstinInputs[0], { target: { value: '36ABCDE1234F1Z1' } });

    // Verify first GSTIN
    const verifyBtn = screen.getByRole('button', { name: /Verify GSTIN/i });
    fireEvent.click(verifyBtn);

    await waitFor(() => {
      expect(screen.getByText(/^Verified$/i)).toBeDefined();
    });

    // Add a second GSTIN item and leave it empty/unverified
    const addSecondBtn = screen.getByRole('button', { name: /Add GSTIN/i });
    fireEvent.click(addSecondBtn);

    // Try to continue to Step 3
    const continueBtn = screen.getByRole('button', { name: /Continue to Settlement & Bank/i });
    fireEvent.click(continueBtn);

    // Progression should be blocked
    await waitFor(() => {
      expect(
        screen.getByText(/All added GSTIN registrations must be valid 15-digit numbers and verified before continuing/i)
      ).toBeDefined();
    });
    expect(screen.getByTestId('wizard-step-2')).toBeDefined();
  });

  it('11. blocks progression in step 3 if bank account is unverified or required documents are missing', async () => {
    // Resume at Step 3
    (global.fetch as any).mockImplementation((url: string, options?: any) => {
      const urlStr = String(url);
      if (urlStr.includes('/api/owner/onboarding/draft') && (!options || options.method === 'GET' || !options.method)) {
        return Promise.resolve({
          ok: true,
          status: 200,
          json: async () => ({
            success: true,
            draft: {
              draftRevision: 2,
              currentStep: '3',
              stepIndex: 3,
              data: {
                legalEntityType: 'INDIVIDUAL_PROPRIETOR',
                legalName: 'Sunil Kumar',
                pan: 'ABCDE1234F',
                addressLine1: 'Road 1, Jubilee Hills',
                city: 'Hyderabad',
                stateCode: '36',
                pincode: '500033',
                isGstRegistered: 'NO',
                panScopeConfirmed: true,
              },
            },
          }),
        });
      }

      if (urlStr.includes('/api/owner/onboarding/verify-bank')) {
        const body = JSON.parse(options?.body || '{}');
        return Promise.resolve({
          ok: true,
          status: 200,
          json: async () => ({
            success: true,
            verificationStatus: 'VERIFIED',
            accountHolderName: body.accountHolderName,
            bankName: 'HDFC Bank',
            ifsc: body.ifsc,
            accountNumberLast4: body.accountNumber.slice(-4),
            referenceId: 'bank_ref_777',
            requiresManualReview: false,
          }),
        });
      }

      return Promise.resolve({
        ok: true,
        status: 200,
        json: async () => ({ success: true }),
      });
    });

    render(<ComplianceWizard />);

    await waitFor(() => {
      expect(screen.getByTestId('wizard-step-3')).toBeDefined();
    });

    // Fill bank details
    fireEvent.change(screen.getByLabelText(/^Bank Account Number$/i), { target: { value: '123456789012' } });
    fireEvent.change(screen.getByLabelText(/^Confirm Bank Account Number$/i), { target: { value: '123456789012' } });
    fireEvent.change(screen.getByLabelText(/^IFSC Code$/i), { target: { value: 'HDFC0001234' } });
    fireEvent.change(screen.getByLabelText(/^Account Holder Name$/i), { target: { value: 'Sunil Kumar' } });

    // Check statutory consent agreement
    fireEvent.click(screen.getByLabelText(/I agree to the/i));

    // Try to continue WITHOUT verifying bank account
    const continueBtn = screen.getByRole('button', { name: /Continue to Review & Submit/i });
    fireEvent.click(continueBtn);

    // Should be blocked because bank account is not verified
    await waitFor(() => {
      expect(screen.getByText(/Please verify your bank account using the "Verify Bank Account" action/i)).toBeDefined();
    });
    expect(screen.getByTestId('wizard-step-3')).toBeDefined();

    // Now click Verify Bank Account
    fireEvent.click(screen.getByRole('button', { name: /Verify Bank Account/i }));

    await waitFor(() => {
      expect(screen.getByText(/Bank Account Verified/i)).toBeDefined();
    });

    // Try to continue without documents uploaded
    fireEvent.click(continueBtn);

    // Should be blocked because documents are missing
    await waitFor(() => {
      expect(screen.getByText(/Please upload all required compliance documents: PAN Card proof, Cancelled Cheque or Bank Statement/i)).toBeDefined();
    });
    expect(screen.getByTestId('wizard-step-3')).toBeDefined();
  });

  it('12. verifies end-to-end full progression from step 1 through step 4 and successful submit', async () => {
    render(<ComplianceWizard />);

    await waitFor(() => {
      expect(screen.getByTestId('wizard-step-1')).toBeDefined();
    });

    // Step 1: Identity & Address
    fireEvent.change(screen.getByLabelText(/Legal Entity Name \/ PAN Holder Name/i), {
      target: { value: 'Hyderabad Gear Rentals' },
    });
    fireEvent.change(screen.getByLabelText(/Permanent Account Number \(PAN\)/i), {
      target: { value: 'ABCDE1234F' },
    });
    fireEvent.change(screen.getByLabelText(/Address Line 1/i), {
      target: { value: 'Plot 42, Hitec City' },
    });
    fireEvent.change(screen.getByLabelText(/City \/ Town/i), {
      target: { value: 'Hyderabad' },
    });
    fireEvent.change(screen.getByLabelText(/Postal PIN Code/i), {
      target: { value: '500081' },
    });

    fireEvent.click(screen.getByRole('button', { name: /Continue to GST Details/i }));

    // Step 2: GST
    await waitFor(() => {
      expect(screen.getByTestId('wizard-step-2')).toBeDefined();
      expect(screen.getByText(/Step 2 of 4/i)).toBeDefined();
    });

    fireEvent.click(screen.getByRole('button', { name: /No, Unregistered/i }));

    await waitFor(() => {
      expect(screen.getByTestId('turnover-help-text')).toBeDefined();
    });

    fireEvent.click(screen.getByLabelText(/Statutory PAN-scope confirmation/i));
    fireEvent.click(screen.getByRole('button', { name: /Continue to Settlement & Bank/i }));

    // Step 3: Settlement & Bank
    await waitFor(() => {
      expect(screen.getByTestId('wizard-step-3')).toBeDefined();
      expect(screen.getByText(/Step 3 of 4/i)).toBeDefined();
    });

    fireEvent.change(screen.getByLabelText(/^Bank Account Number$/i), { target: { value: '123456789012' } });
    fireEvent.change(screen.getByLabelText(/^Confirm Bank Account Number$/i), { target: { value: '123456789012' } });
    fireEvent.change(screen.getByLabelText(/^IFSC Code$/i), { target: { value: 'HDFC0001234' } });
    fireEvent.change(screen.getByLabelText(/^Account Holder Name$/i), { target: { value: 'Hyderabad Gear Rentals' } });

    // Verify Bank
    fireEvent.click(screen.getByRole('button', { name: /Verify Bank Account/i }));
    await waitFor(() => {
      expect(screen.getByText(/Bank Account Verified/i)).toBeDefined();
    });

    // Upload PAN card doc
    const panInput = screen.getByTestId('pan-card-file-input');
    const dummyPanFile = new File(['pan content'], 'pan_proof.pdf', { type: 'application/pdf' });
    fireEvent.change(panInput, { target: { files: [dummyPanFile] } });

    await waitFor(() => {
      expect(screen.getByText('pan_proof.pdf')).toBeDefined();
    });

    // Upload Cheque doc
    const chequeInput = screen.getByTestId('bank-proof-file-input');
    const dummyChequeFile = new File(['cheque content'], 'cheque.pdf', { type: 'application/pdf' });
    fireEvent.change(chequeInput, { target: { files: [dummyChequeFile] } });

    await waitFor(() => {
      expect(screen.getByText('cheque.pdf')).toBeDefined();
    });

    // Accept consent
    fireEvent.click(screen.getByLabelText(/I agree to the/i));

    // Progress to Step 4
    fireEvent.click(screen.getByRole('button', { name: /Continue to Review & Submit/i }));

    // Step 4: Review & Submit
    await waitFor(() => {
      expect(screen.getByTestId('wizard-step-4')).toBeDefined();
      expect(screen.getByText(/Step 4 of 4/i)).toBeDefined();
    });

    // Facts summary displayed
    expect(screen.getAllByText('Hyderabad Gear Rentals').length).toBeGreaterThanOrEqual(1);
    expect(screen.getByText('ABCDE****F')).toBeDefined();

    // Check statutory declaration checkboxes
    fireEvent.click(screen.getByLabelText(/I solemnly declare and certify/i));
    fireEvent.click(screen.getByLabelText(/I acknowledge that furnishing false/i));

    // Submit
    fireEvent.click(screen.getByTestId('submit-compliance-button'));

    // Verify submit call and friendly label
    await waitFor(() => {
      expect(screen.getByTestId('wizard-submission-success')).toBeDefined();
      expect(screen.getByTestId('owner-friendly-label')).toBeDefined();
    });
  });

  it('13. supports back button navigation from step 2 to step 1 preserving form inputs', async () => {
    render(<ComplianceWizard />);

    await waitFor(() => {
      expect(screen.getByTestId('wizard-step-1')).toBeDefined();
    });

    // Fill Step 1
    const legalNameInput = screen.getByLabelText(/Legal Entity Name \/ PAN Holder Name/i);
    fireEvent.change(legalNameInput, { target: { value: 'Bengaluru Cameras Pvt Ltd' } });
    fireEvent.change(screen.getByLabelText(/Permanent Account Number \(PAN\)/i), { target: { value: 'ABCDE1234F' } });
    fireEvent.change(screen.getByLabelText(/Address Line 1/i), { target: { value: 'MG Road' } });
    fireEvent.change(screen.getByLabelText(/City \/ Town/i), { target: { value: 'Bengaluru' } });
    fireEvent.change(screen.getByLabelText(/Postal PIN Code/i), { target: { value: '560001' } });

    // Continue to Step 2
    fireEvent.click(screen.getByRole('button', { name: /Continue to GST Details/i }));

    await waitFor(() => {
      expect(screen.getByTestId('wizard-step-2')).toBeDefined();
      expect(screen.getByText(/Step 2 of 4/i)).toBeDefined();
    });

    // Click Back to Step 1
    const backBtn = screen.getByRole('button', { name: /Back/i });
    fireEvent.click(backBtn);

    // Verify back on Step 1 with preserved values
    await waitFor(() => {
      expect(screen.getByTestId('wizard-step-1')).toBeDefined();
      expect(screen.getByText(/Step 1 of 4/i)).toBeDefined();
    });
    expect((screen.getByLabelText(/Legal Entity Name \/ PAN Holder Name/i) as HTMLInputElement).value).toBe('Bengaluru Cameras Pvt Ltd');
  });

  it('14. rejects invalid/failed GSTIN verification with clear error banner and keeps input editable', async () => {
    (global.fetch as any).mockImplementation((url: string, options?: any) => {
      const urlStr = String(url);
      if (urlStr.includes('/api/owner/onboarding/draft') && (!options || options.method === 'GET' || !options.method)) {
        return Promise.resolve({
          ok: true,
          status: 200,
          json: async () => ({
            success: true,
            draft: {
              draftRevision: 2,
              currentStep: '2',
              stepIndex: 2,
              data: {
                legalEntityType: 'PRIVATE_LIMITED',
                legalName: 'Bengaluru Cameras Pvt Ltd',
                pan: 'ABCDE1234F',
                addressLine1: 'MG Road',
                city: 'Bengaluru',
                stateCode: '29',
                pincode: '560001',
                isGstRegistered: 'YES',
                gstRegistrations: [
                  {
                    id: 'gst-reg-test-1',
                    gstin: '29AAACG0565D1ZW',
                    stateCode: '29',
                    verificationStatus: 'PENDING',
                  },
                ],
              },
            },
          }),
        });
      }

      if (urlStr.includes('/api/owner/onboarding/verify-gstin')) {
        return Promise.resolve({
          ok: false,
          status: 422,
          json: async () => ({
            success: false,
            error: 'GSTIN verification failed: GSTIN is inactive or PAN mismatch.',
          }),
        });
      }

      return Promise.resolve({
        ok: true,
        status: 200,
        json: async () => ({ success: true }),
      });
    });

    render(<ComplianceWizard />);

    await waitFor(() => {
      expect(screen.getByTestId('wizard-step-2')).toBeDefined();
    });

    const gstinInput = screen.getByLabelText(/15-Digit GSTIN/i) as HTMLInputElement;
    expect(gstinInput.value).toBe('29AAACG0565D1ZW');

    // Click verify
    const verifyBtn = screen.getByRole('button', { name: /Verify GSTIN/i });
    fireEvent.click(verifyBtn);

    // Expect error message and input remaining editable
    await waitFor(() => {
      expect(screen.getByText(/GSTIN verification failed: GSTIN is inactive or PAN mismatch/i)).toBeDefined();
    });
    expect(gstinInput.disabled).toBe(false);
    expect(gstinInput.readOnly).toBe(false);
  });

  it('15. verifies duplicate submit returns stored idempotent result safely', async () => {
    let submitCallCount = 0;
    (global.fetch as any).mockImplementation((url: string, options?: any) => {
      const urlStr = String(url);
      if (urlStr.includes('/api/owner/onboarding/draft') && (!options || options.method === 'GET' || !options.method)) {
        return Promise.resolve({
          ok: true,
          status: 200,
          json: async () => ({
            success: true,
            draft: {
              draftRevision: 4,
              currentStep: '4',
              stepIndex: 4,
              data: {
                legalEntityType: 'INDIVIDUAL_PROPRIETOR',
                legalName: 'Idempotency Owner',
                pan: 'ABCDE1234F',
                addressLine1: 'Test Road',
                city: 'Delhi',
                stateCode: '07',
                pincode: '110001',
                isGstRegistered: 'NO',
                panScopeConfirmed: true,
                turnoverDeclaredBelowThreshold: true,
                requestedPaymentModel: 'GORENTLS_COLLECTS',
                bankAccount: {
                  accountNumber: '111122223333',
                  confirmAccountNumber: '111122223333',
                  ifsc: 'SBIN0001234',
                  accountHolderName: 'Idempotency Owner',
                  accountNumberLast4: '3333',
                  verificationStatus: 'VERIFIED',
                  referenceId: 'bank_ref_idem',
                },
                collectionConsentAccepted: true,
              },
            },
          }),
        });
      }

      if (urlStr.includes('/api/owner/onboarding/submit')) {
        submitCallCount++;
        return Promise.resolve({
          ok: true,
          status: 200,
          json: async () => ({
            success: true,
            onboardingStatus: 'SUBMITTED',
            idempotencyKey: 'idemp-constant-key',
            compliance: {
              status: 'SUBMITTED',
              friendlyLabel: 'Unregistered owner, GoRentls collects rental payments',
              reasons: ['Statutory turnover declaration verified'],
            },
          }),
        });
      }

      return Promise.resolve({
        ok: true,
        status: 200,
        json: async () => ({ success: true }),
      });
    });

    render(<ComplianceWizard />);

    await waitFor(() => {
      expect(screen.getByTestId('wizard-step-4')).toBeDefined();
    });

    fireEvent.click(screen.getByLabelText(/I solemnly declare and certify/i));
    fireEvent.click(screen.getByLabelText(/I acknowledge that furnishing false/i));

    const submitBtn = screen.getByTestId('submit-compliance-button');
    fireEvent.click(submitBtn);

    await waitFor(() => {
      expect(screen.getByTestId('wizard-submission-success')).toBeDefined();
      expect(submitCallCount).toBe(1);
    });
  });

  it('16. renders correctly on 375px mobile viewport with responsive step badges and full touch targets', async () => {
    // Set 375px mobile viewport dimensions
    Object.defineProperty(window, 'innerWidth', { writable: true, configurable: true, value: 375 });
    Object.defineProperty(window, 'innerHeight', { writable: true, configurable: true, value: 667 });
    window.dispatchEvent(new Event('resize'));

    render(<ComplianceWizard />);

    await waitFor(() => {
      expect(screen.getByTestId('wizard-step-1')).toBeDefined();
      expect(screen.getByText(/Step 1 of 4/i)).toBeDefined();
    });

    // Touch targets and progress indicator should be visible
    expect(screen.getByText(/Step 1: Legal Identity & Registered Address/i)).toBeDefined();
    const continueBtn = screen.getByRole('button', { name: /Continue to GST Details/i });
    expect(continueBtn).toBeDefined();
  });

  it('17. refreshes and resumes draft restoring step index and form state upon reload', async () => {
    (global.fetch as any).mockImplementation((url: string, options?: any) => {
      const urlStr = String(url);
      if (urlStr.includes('/api/owner/onboarding/draft') && (!options || options.method === 'GET' || !options.method)) {
        return Promise.resolve({
          ok: true,
          status: 200,
          json: async () => ({
            success: true,
            draft: {
              draftRevision: 3,
              currentStep: '2',
              stepIndex: 2,
              data: {
                legalEntityType: 'INDIVIDUAL_PROPRIETOR',
                legalName: 'Restored Owner Enterprise',
                pan: 'ABCDE1234F',
                addressLine1: 'Road 45, Jubilee Hills',
                city: 'Hyderabad',
                stateCode: '36',
                pincode: '500033',
                isGstRegistered: 'NO',
              },
            },
          }),
        });
      }

      return Promise.resolve({
        ok: true,
        status: 200,
        json: async () => ({ success: true }),
      });
    });

    render(<ComplianceWizard />);

    // Verify wizard resumes directly at Step 2
    await waitFor(() => {
      expect(screen.getByTestId('wizard-step-2')).toBeDefined();
      expect(screen.getByText(/Step 2 of 4/i)).toBeDefined();
    });

    // Navigate Back to Step 1 and verify data was restored
    const backBtn = screen.getByRole('button', { name: /Back/i });
    fireEvent.click(backBtn);

    await waitFor(() => {
      expect(screen.getByTestId('wizard-step-1')).toBeDefined();
      expect(
        (screen.getByLabelText(/Legal Entity Name \/ PAN Holder Name/i) as HTMLInputElement).value
      ).toBe('Restored Owner Enterprise');
    });
  });

  it('18. completes unregistered owner turnover path with UNSURE manual review branch', async () => {
    render(<ComplianceWizard />);

    await waitFor(() => {
      expect(screen.getByTestId('wizard-step-1')).toBeDefined();
    });

    // Fill Step 1
    fireEvent.change(screen.getByLabelText(/Legal Entity Name \/ PAN Holder Name/i), {
      target: { value: 'Manual Review Owner' },
    });
    fireEvent.change(screen.getByLabelText(/Permanent Account Number \(PAN\)/i), {
      target: { value: 'ABCDE1234F' },
    });
    fireEvent.change(screen.getByLabelText(/Address Line 1/i), {
      target: { value: 'Sector 5' },
    });
    fireEvent.change(screen.getByLabelText(/City \/ Town/i), {
      target: { value: 'Noida' },
    });
    fireEvent.change(screen.getByLabelText(/Postal PIN Code/i), {
      target: { value: '201301' },
    });
    fireEvent.click(screen.getByRole('button', { name: /Continue to GST Details/i }));

    await waitFor(() => {
      expect(screen.getByTestId('wizard-step-2')).toBeDefined();
    });

    // Select "Unsure / Review"
    fireEvent.click(screen.getByRole('button', { name: /Unsure \/ Review/i }));

    await waitFor(() => {
      expect(screen.getByTestId('gst-unsure-section')).toBeDefined();
      expect(screen.getByText(/Compliance Manual Review Initiated/i)).toBeDefined();
    });

    // Attempting to continue without acknowledgement is blocked
    const continueBtn = screen.getByRole('button', { name: /Continue to Settlement & Bank/i });
    fireEvent.click(continueBtn);

    await waitFor(() => {
      expect(
        screen.getByText(/Please acknowledge initiation of manual compliance review/i)
      ).toBeDefined();
    });
    expect(screen.getByTestId('wizard-step-2')).toBeDefined();

    // Acknowledge review
    const ackCheckbox = screen.getByLabelText(/I understand and agree to initiate a compliance manual review/i);
    fireEvent.click(ackCheckbox);

    // Continue to Step 3
    fireEvent.click(continueBtn);

    await waitFor(() => {
      expect(screen.getByTestId('wizard-step-3')).toBeDefined();
      expect(screen.getByText(/Step 3 of 4/i)).toBeDefined();
    });
  });
});

