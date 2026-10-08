// gorentals-frontend/__tests__/owner-kyc-flow.test.tsx
import React from 'react';
import { describe, it, expect, vi, beforeEach } from 'vitest';
import { render, screen, fireEvent, waitFor } from '@testing-library/react';
import OwnerKYCPage from '@/app/(dashboard)/owner/kyc/page';
import DashboardKYCPage from '@/app/(dashboard)/dashboard/kyc/page';

// Mock router
const mockPush = vi.fn();
const mockBack = vi.fn();
vi.mock('next/navigation', () => ({
  useRouter: () => ({ push: mockPush, back: mockBack, replace: vi.fn() }),
  usePathname: () => '/owner/kyc',
}));

const { mockUser, mockToast } = vi.hoisted(() => {
  const user = { id: 'test-owner-uuid-1234', email: 'owner@test.com' };
  const toastFn: any = vi.fn();
  toastFn.success = vi.fn();
  toastFn.error = vi.fn();
  toastFn.loading = vi.fn(() => 'toast-id');
  return { mockUser: user, mockToast: toastFn };
});

vi.mock('@/hooks/useAuth', () => ({
  useAuth: () => ({
    user: mockUser,
    isLoading: false,
    isAdmin: false,
  }),
}));

vi.mock('react-hot-toast', () => ({
  toast: mockToast,
  default: mockToast,
}));

// Mock VerifiedAddressField
vi.mock('@/components/maps/VerifiedAddressField', () => ({
  VerifiedAddressField: ({ value, onChange }: any) => (
    <div data-testid="verified-address-field">
      <input
        data-testid="mock-address-input"
        value={value.addressLine || ''}
        onChange={(e) =>
          onChange({
            ...value,
            addressLine: e.target.value,
            city: 'Hyderabad',
            state: 'Telangana',
            postalCode: '500081',
            lat: 17.44,
            lng: 78.38,
            isVerified: true,
            source: 'manual',
          })
        }
      />
    </div>
  ),
}));

// Mock addressValidation
vi.mock('@/lib/addressValidation', () => ({
  validateVerifiedAddress: () => ({ isValid: true }),
}));

// Mock Supabase
let realtimeKycCallback: ((payload: any) => void) | null = null;
let realtimeProfileCallback: ((payload: any) => void) | null = null;

const mockUpsert = vi.fn().mockReturnValue({
  select: vi.fn().mockReturnValue({
    single: vi.fn().mockResolvedValue({
      data: {
        id: 'kyc-app-1',
        user_id: 'test-owner-uuid-1234',
        store_name: 'Super Gear Rentals',
        store_phone: '+91 99999 88888',
        store_email: 'store@test.com',
        store_type: 'CAR_BIKE_STORE',
        store_address_line1: 'Road No 1',
        store_city: 'Hyderabad',
        store_state: 'Telangana',
        store_pincode: '500081',
        products_description: 'Cameras & gear',
        products_quantity_summary: '10 units',
        passkey: '123456',
        aadhaar_front_url: 'test-owner-uuid-1234/aadhaar_front_123.jpg',
        aadhaar_back_url: null,
        store_bill_url: null,
        store_photo_url: null,
        status: 'SUBMITTED',
      },
      error: null,
    }),
  }),
});

const mockSelect = vi.fn();
const mockUpload = vi.fn().mockResolvedValue({ data: { path: 'path' }, error: null });

vi.mock('@/lib/supabase', () => ({
  supabase: {
    from: (table: string) => {
      if (table === 'owner_kyc_applications') {
        return {
          select: () => ({
            eq: () => ({
              maybeSingle: () => mockSelect(),
            }),
          }),
          upsert: (...args: any[]) => mockUpsert(...args),
        };
      }
      if (table === 'user_profiles') {
        return {
          update: () => ({
            eq: vi.fn().mockResolvedValue({ error: null }),
          }),
        };
      }
      return {
        select: vi.fn(),
        update: vi.fn(),
      };
    },
    storage: {
      from: () => ({
        upload: (...args: any[]) => mockUpload(...args),
      }),
    },
    channel: (channelName: string) => ({
      on: (_event: string, config: any, callback: any) => {
        if (config.table === 'owner_kyc_applications') {
          realtimeKycCallback = callback;
        }
        if (config.table === 'user_profiles') {
          realtimeProfileCallback = callback;
        }
        return {
          subscribe: (fn?: (status: string) => void) => {
            if (fn) fn('SUBSCRIBED');
            return {};
          },
        };
      },
    }),
    removeChannel: vi.fn(),
  },
}));

describe('Owner KYC Form & Real-Time Flow', () => {
  beforeEach(() => {
    vi.clearAllMocks();
    realtimeKycCallback = null;
    realtimeProfileCallback = null;
    mockSelect.mockResolvedValue({ data: null, error: null });
  });

  it('renders initial form with simplified single document upload and no legacy upload boxes', async () => {
    render(<OwnerKYCPage />);

    await waitFor(() => {
      expect(screen.getByText('Store Verification KYC')).toBeDefined();
    });

    // Check store fields
    expect(screen.getByLabelText(/Store Name/i)).toBeDefined();
    expect(screen.getByLabelText(/Store Contact Number/i)).toBeDefined();
    expect(screen.getByLabelText(/Store Email Address/i)).toBeDefined();
    expect(screen.getByLabelText(/Store Rental Type/i)).toBeDefined();
    expect(screen.getByLabelText(/What items do you rent out/i)).toBeDefined();
    expect(screen.getByLabelText(/Total Units Summary/i)).toBeDefined();
    expect(screen.getByLabelText(/6-Digit Secure Passkey/i)).toBeDefined();

    // Check document upload: ONLY Aadhaar Front
    expect(screen.getByText(/Aadhaar Card Front \*/i)).toBeDefined();

    // STRICT CHECKS: Aadhaar Back, Electricity Bill, and Store Photo must NOT be present
    expect(screen.queryByText(/Aadhaar Card Back/i)).toBeNull();
    expect(screen.queryByText(/Electricity Bill/i)).toBeNull();
    expect(screen.queryByText(/Store Front/i)).toBeNull();
    expect(screen.queryByText(/Interior Photo/i)).toBeNull();
    expect(screen.queryByLabelText(/Current Store or Electricity Bill/i)).toBeNull();
    expect(screen.queryByLabelText(/Store Front or Interior Photo/i)).toBeNull();

    // Check compliance bridge link
    expect(screen.getAllByText(/Owner Compliance/i).length).toBeGreaterThan(0);
  });

  it('renders canonical /dashboard/kyc page and mounts OwnerKYCPage component', async () => {
    render(<DashboardKYCPage />);

    await waitFor(() => {
      expect(screen.getByText('Store Verification KYC')).toBeDefined();
    });
    expect(screen.getByText(/Aadhaar Card Front \*/i)).toBeDefined();
    expect(screen.queryByText(/Electricity Bill/i)).toBeNull();
  });

  it('submits form successfully with only Aadhaar Front upload and displays submitted status', async () => {
    render(<OwnerKYCPage />);

    await waitFor(() => {
      expect(screen.getByLabelText(/Store Name/i)).toBeDefined();
    });

    // Fill form
    fireEvent.change(screen.getByLabelText(/Store Name/i), { target: { value: 'Hyderabad Gear Hub' } });
    fireEvent.change(screen.getByLabelText(/Store Contact Number/i), { target: { value: '+91 98765 43210' } });
    fireEvent.change(screen.getByLabelText(/Store Email Address/i), { target: { value: 'contact@gearhub.com' } });
    fireEvent.change(screen.getByLabelText(/What items do you rent out/i), { target: { value: 'Sony FX3, DJI Drones' } });
    fireEvent.change(screen.getByLabelText(/Total Units Summary/i), { target: { value: '15 units' } });
    fireEvent.change(screen.getByLabelText(/6-Digit Secure Passkey/i), { target: { value: '654321' } });

    // Fill address via mock input
    fireEvent.change(screen.getByTestId('mock-address-input'), { target: { value: 'Madhapur Main Road' } });

    // Upload Aadhaar Front file
    const file = new File(['dummy-aadhaar-content'], 'aadhaar_front.jpg', { type: 'image/jpeg' });
    const fileInput = screen.getByLabelText(/Aadhaar Card Front/i);
    fireEvent.change(fileInput, { target: { files: [file] } });

    // Submit form
    const submitBtn = screen.getByText('Submit KYC Application');
    fireEvent.submit(submitBtn.closest('form')!);

    await waitFor(() => {
      expect(mockUpload).toHaveBeenCalled();
      expect(mockUpsert).toHaveBeenCalled();
    });

    const payload = mockUpsert.mock.calls[0][0];
    expect(payload.store_name).toBe('Hyderabad Gear Hub');
    expect(payload.passkey).toBe('654321');
    expect(payload.aadhaar_front_url).toContain('aadhaar_front');
    // Verify removed fields are null
    expect(payload.aadhaar_back_url).toBeNull();
    expect(payload.store_bill_url).toBeNull();
    expect(payload.store_photo_url).toBeNull();

    // Verify submitted banner is shown
    await waitFor(() => {
      expect(screen.getByText('Store KYC Submitted successfully!')).toBeDefined();
    });
  });

  it('updates in real time when status changes to APPROVED', async () => {
    // Initial render with existing SUBMITTED kyc
    mockSelect.mockResolvedValue({
      data: {
        id: 'kyc-app-1',
        user_id: 'test-owner-uuid-1234',
        store_name: 'Hyderabad Gear Hub',
        store_phone: '+91 98765 43210',
        store_email: 'contact@gearhub.com',
        store_type: 'CAMERA_STORE',
        store_address_line1: 'Madhapur Main Road',
        store_city: 'Hyderabad',
        store_state: 'Telangana',
        store_pincode: '500081',
        products_description: 'Cameras',
        products_quantity_summary: '5 units',
        passkey: '654321',
        aadhaar_front_url: 'path/to/front.jpg',
        status: 'SUBMITTED',
      },
      error: null,
    });

    render(<OwnerKYCPage />);

    await waitFor(() => {
      expect(screen.getByText('Store KYC Submitted successfully!')).toBeDefined();
    });

    // Simulate Supabase Realtime broadcast event updating status to APPROVED
    expect(realtimeKycCallback).toBeTypeOf('function');
    realtimeKycCallback!({
      eventType: 'UPDATE',
      new: {
        id: 'kyc-app-1',
        user_id: 'test-owner-uuid-1234',
        store_name: 'Hyderabad Gear Hub',
        store_type: 'CAMERA_STORE',
        store_address_line1: 'Madhapur Main Road',
        store_city: 'Hyderabad',
        status: 'APPROVED',
      },
    });

    // Check that APPROVED state banner renders in real time
    await waitFor(() => {
      expect(screen.getByText('Store KYC Verified & Approved!')).toBeDefined();
      expect(screen.getByText(/Statutory Payout Compliance/i)).toBeDefined();
    });
  });

  it('updates in real time when video call is scheduled', async () => {
    mockSelect.mockResolvedValue({
      data: {
        id: 'kyc-app-1',
        user_id: 'test-owner-uuid-1234',
        store_name: 'Hyderabad Gear Hub',
        store_type: 'CAMERA_STORE',
        store_address_line1: 'Madhapur Main Road',
        store_city: 'Hyderabad',
        status: 'SUBMITTED',
      },
      error: null,
    });

    render(<OwnerKYCPage />);

    await waitFor(() => {
      expect(screen.getByText('Store KYC Submitted successfully!')).toBeDefined();
    });

    // Simulate realtime event: VIDEO_CALL_SCHEDULED
    realtimeKycCallback!({
      eventType: 'UPDATE',
      new: {
        id: 'kyc-app-1',
        user_id: 'test-owner-uuid-1234',
        store_name: 'Hyderabad Gear Hub',
        store_type: 'CAMERA_STORE',
        store_address_line1: 'Madhapur Main Road',
        store_city: 'Hyderabad',
        status: 'VIDEO_CALL_SCHEDULED',
        video_call_scheduled_at: '2026-10-15T10:00:00Z',
        video_call_link: 'https://meet.google.com/xyz-test',
      },
    });

    await waitFor(() => {
      expect(screen.getByText('Live Video Call Verification Scheduled!')).toBeDefined();
      expect(screen.getByText(/Join Video Verification Session/i)).toBeDefined();
    });
  });

  it('rejects oversized files exceeding 10MB limit and alerts user', async () => {
    render(<OwnerKYCPage />);

    await waitFor(() => {
      expect(screen.getByLabelText(/Aadhaar Card Front/i)).toBeDefined();
    });

    // Create a 12MB file mock
    const largeFile = new File(['x'.repeat(100)], 'huge_scan.pdf', { type: 'application/pdf' });
    Object.defineProperty(largeFile, 'size', { value: 12 * 1024 * 1024 });

    const fileInput = screen.getByLabelText(/Aadhaar Card Front/i);
    fireEvent.change(fileInput, { target: { files: [largeFile] } });

    expect(mockToast.error).toHaveBeenCalledWith('File size cannot exceed 10MB');
  });

  it('rejects unsupported MIME types (e.g. text/plain or exe)', async () => {
    render(<OwnerKYCPage />);

    await waitFor(() => {
      expect(screen.getByLabelText(/Aadhaar Card Front/i)).toBeDefined();
    });

    const invalidFile = new File(['content'], 'document.txt', { type: 'text/plain' });
    const fileInput = screen.getByLabelText(/Aadhaar Card Front/i);
    fireEvent.change(fileInput, { target: { files: [invalidFile] } });

    expect(mockToast.error).toHaveBeenCalledWith(
      'Please upload a valid JPEG, PNG, WebP image or PDF document'
    );
  });

  it('updates in real time when status transitions to REJECTED and provides reapply form', async () => {
    mockSelect.mockResolvedValue({
      data: {
        id: 'kyc-app-1',
        user_id: 'test-owner-uuid-1234',
        store_name: 'Hyderabad Gear Hub',
        status: 'SUBMITTED',
      },
      error: null,
    });

    render(<OwnerKYCPage />);

    await waitFor(() => {
      expect(screen.getByText('Store KYC Submitted successfully!')).toBeDefined();
    });

    // Simulate rejection event
    realtimeKycCallback!({
      eventType: 'UPDATE',
      new: {
        id: 'kyc-app-1',
        user_id: 'test-owner-uuid-1234',
        store_name: 'Hyderabad Gear Hub',
        status: 'REJECTED',
        rejection_reason: 'Aadhaar image was blurry and unreadable',
      },
    });

    await waitFor(() => {
      expect(screen.getByText('Application Rejected — Please Reapply')).toBeDefined();
      expect(screen.getByText('Aadhaar image was blurry and unreadable')).toBeDefined();
      // Form should now be rendered for correction
      expect(screen.getByText('Submit KYC Application')).toBeDefined();
    });
  });

  it('rejects empty 0-byte file uploads and alerts user', async () => {
    render(<OwnerKYCPage />);

    await waitFor(() => {
      expect(screen.getByLabelText(/Aadhaar Card Front/i)).toBeDefined();
    });

    const emptyFile = new File([], 'empty.pdf', { type: 'application/pdf' });
    const fileInput = screen.getByLabelText(/Aadhaar Card Front/i);
    fireEvent.change(fileInput, { target: { files: [emptyFile] } });

    expect(mockToast.error).toHaveBeenCalledWith('Uploaded file is empty. Please select a valid document.');
  });

  it('validates passkey must strictly be 6 numeric digits before submission', async () => {
    render(<OwnerKYCPage />);

    await waitFor(() => {
      expect(screen.getByLabelText(/Store Name/i)).toBeDefined();
    });

    fireEvent.change(screen.getByLabelText(/Store Name/i), { target: { value: 'Test Store' } });
    fireEvent.change(screen.getByLabelText(/Store Contact Number/i), { target: { value: '+91 99999 88888' } });
    fireEvent.change(screen.getByLabelText(/Store Email Address/i), { target: { value: 'store@test.com' } });
    fireEvent.change(screen.getByLabelText(/What items do you rent out/i), { target: { value: 'Cameras' } });
    fireEvent.change(screen.getByLabelText(/Total Units Summary/i), { target: { value: '5' } });
    fireEvent.change(screen.getByTestId('mock-address-input'), { target: { value: 'Hyderabad' } });

    // Invalid 5-digit passkey
    fireEvent.change(screen.getByLabelText(/6-Digit Secure Passkey/i), { target: { value: '12345' } });

    const file = new File(['content'], 'aadhaar.jpg', { type: 'image/jpeg' });
    fireEvent.change(screen.getByLabelText(/Aadhaar Card Front/i), { target: { files: [file] } });

    const submitBtn = screen.getByText('Submit KYC Application');
    fireEvent.submit(submitBtn.closest('form')!);

    expect(mockToast.error).toHaveBeenCalledWith('Passkey must be exactly 6 numeric digits');
    expect(mockUpsert).not.toHaveBeenCalled();
  });

  it('handles real-time DELETE event by resetting application back to fillable form', async () => {
    mockSelect.mockResolvedValue({
      data: {
        id: 'kyc-app-1',
        user_id: 'test-owner-uuid-1234',
        store_name: 'Hyderabad Gear Hub',
        status: 'SUBMITTED',
      },
      error: null,
    });

    render(<OwnerKYCPage />);

    await waitFor(() => {
      expect(screen.getByText('Store KYC Submitted successfully!')).toBeDefined();
    });

    // Simulate DELETE event
    realtimeKycCallback!({
      eventType: 'DELETE',
      old: { id: 'kyc-app-1' },
    });

    await waitFor(() => {
      expect(screen.getByText('Submit KYC Application')).toBeDefined();
    });
  });

  it('preserves existing aadhaar front URL when resubmitting without selecting a new file', async () => {
    mockSelect.mockResolvedValue({
      data: {
        id: 'kyc-app-1',
        user_id: 'test-owner-uuid-1234',
        store_name: 'Hyderabad Gear Hub',
        store_phone: '+91 98765 43210',
        store_email: 'contact@gearhub.com',
        store_type: 'CAMERA_STORE',
        store_address_line1: 'Madhapur Main Road',
        store_city: 'Hyderabad',
        store_state: 'Telangana',
        store_pincode: '500081',
        products_description: 'Cameras',
        products_quantity_summary: '5 units',
        passkey: '654321',
        aadhaar_front_url: 'existing-aadhaar-path.jpg',
        status: 'REJECTED',
        rejection_reason: 'Please clarify inventory details',
      },
      error: null,
    });

    render(<OwnerKYCPage />);

    await waitFor(() => {
      expect(screen.getByText('Application Rejected — Please Reapply')).toBeDefined();
      expect(screen.getByText('Document on File')).toBeDefined();
    });

    // Submit without attaching new file
    const submitBtn = screen.getByText('Submit KYC Application');
    fireEvent.submit(submitBtn.closest('form')!);

    await waitFor(() => {
      expect(mockUpsert).toHaveBeenCalled();
    });

    const payload = mockUpsert.mock.calls[0][0];
    expect(payload.aadhaar_front_url).toBe('existing-aadhaar-path.jpg');
    expect(payload.aadhaar_back_url).toBeNull();
    expect(payload.store_bill_url).toBeNull();
    expect(payload.store_photo_url).toBeNull();
  });
});


