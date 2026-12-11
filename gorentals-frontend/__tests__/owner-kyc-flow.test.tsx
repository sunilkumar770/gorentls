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
    vi.stubGlobal('fetch', vi.fn().mockImplementation((url: string) => {
      if (typeof url === 'string' && url.includes('/api/owner/kyc/draft')) {
        return Promise.resolve({
          ok: true,
          json: async () => ({ success: true, draft: null }),
        });
      }
      return Promise.resolve({
        ok: true,
        json: async () => ({ success: true }),
      });
    }));
  });

  it('renders initial form with Stepper, single document upload, and no compliance link-outs', async () => {
    render(<OwnerKYCPage />);

    await waitFor(() => {
      expect(screen.getByText('Store Details & Location')).toBeDefined();
    });

    // Check Stepper items
    expect(screen.getAllByText('Store Details').length).toBeGreaterThan(0);
    expect(screen.getAllByText('GST Declaration').length).toBeGreaterThan(0);

    // Check store fields
    expect(screen.getByLabelText(/Store Name/i)).toBeDefined();
    expect(screen.getByLabelText(/Store Contact Number/i)).toBeDefined();
    expect(screen.getByLabelText(/Store Email Address/i)).toBeDefined();
    expect(screen.getByLabelText(/Store Rental Type/i)).toBeDefined();
    expect(screen.getByLabelText(/What items do you rent out/i)).toBeDefined();
    expect(screen.getByLabelText(/Total Units Summary/i)).toBeDefined();
    expect(screen.queryByLabelText(/6-Digit Secure Passkey/i)).toBeNull();

    // Check document upload: ONLY Aadhaar Front
    expect(screen.getByText(/Aadhaar Card Front \*/i)).toBeDefined();

    // STRICT CHECKS: Aadhaar Back, Electricity Bill, and Store Photo must NOT be present
    expect(screen.queryByText(/Aadhaar Card Back/i)).toBeNull();
    expect(screen.queryByText(/Electricity Bill/i)).toBeNull();
    expect(screen.queryByText(/Store Front/i)).toBeNull();
    expect(screen.queryByText(/Interior Photo/i)).toBeNull();
    expect(screen.queryByLabelText(/Current Store or Electricity Bill/i)).toBeNull();
    expect(screen.queryByLabelText(/Store Front or Interior Photo/i)).toBeNull();

    // Compliance link-outs must be completely eliminated
    expect(screen.queryByText(/Owner Compliance/i)).toBeNull();
    expect(screen.queryByText(/Statutory Tax & Settlement Compliance/i)).toBeNull();

    // Submit button replaced with Next: GST Declaration
    expect(screen.getAllByText(/Next: GST Declaration/i).length).toBeGreaterThan(0);
    expect(screen.queryByText('Submit KYC Application')).toBeNull();
  });

  it('renders canonical /dashboard/kyc page and mounts OwnerKYCPage component', async () => {
    render(<DashboardKYCPage />);

    await waitFor(() => {
      expect(screen.getByText('Store Details & Location')).toBeDefined();
    });
    expect(screen.getByText(/Aadhaar Card Front \*/i)).toBeDefined();
    expect(screen.queryByText(/Electricity Bill/i)).toBeNull();
  });

  it('validates Step 0, saves draft to server, and navigates to /dashboard/kyc/gst', async () => {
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

    // Fill address via mock input
    fireEvent.change(screen.getByTestId('mock-address-input'), { target: { value: 'Madhapur Main Road' } });

    // Upload Aadhaar Front file
    const file = new File(['dummy-aadhaar-content'], 'aadhaar_front.jpg', { type: 'image/jpeg' });
    const fileInput = screen.getByLabelText(/Aadhaar Card Front/i);
    fireEvent.change(fileInput, { target: { files: [file] } });

    // Click Next button
    const nextBtn = screen.getAllByText(/Next: GST Declaration/i)[0];
    fireEvent.submit(nextBtn.closest('form')!);

    await waitFor(() => {
      expect(mockUpload).toHaveBeenCalled();
      expect(global.fetch).toHaveBeenCalledWith('/api/owner/kyc/draft', expect.anything());
      expect(mockPush).toHaveBeenCalledWith('/dashboard/kyc/gst');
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
        aadhaar_front_url: 'path.jpg',
        status: 'SUBMITTED',
      },
      error: null,
    });

    render(<OwnerKYCPage />);

    await waitFor(() => {
      expect(screen.getByText('Store KYC Submitted successfully!')).toBeDefined();
    });

    // Simulate real-time UPDATE event from Supabase postgres_changes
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

    await waitFor(() => {
      expect(screen.getByText('Store KYC Verified & Approved!')).toBeDefined();
    });

    expect(mockToast.success).toHaveBeenCalledWith(
      'Your Store KYC has been APPROVED in real-time!',
      expect.anything()
    );
  });

  it('updates in real time when status changes to REJECTED and displays rejection reason', async () => {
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

    // Simulate real-time REJECTED event
    realtimeKycCallback!({
      eventType: 'UPDATE',
      new: {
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
        status: 'REJECTED',
        rejection_reason: 'Aadhaar image was blurry and unreadable',
      },
    });

    await waitFor(() => {
      expect(screen.getByText('Application Rejected — Please Reapply')).toBeDefined();
      expect(screen.getByText('Aadhaar image was blurry and unreadable')).toBeDefined();
      // Form should now be rendered for correction with Next button
      expect(screen.getAllByText(/Next: GST Declaration/i).length).toBeGreaterThan(0);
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

  it('confirms passkey field and all banner references have been eliminated', async () => {
    render(<OwnerKYCPage />);

    await waitFor(() => {
      expect(screen.getByLabelText(/Store Name/i)).toBeDefined();
    });

    expect(screen.queryByLabelText(/6-Digit Secure Passkey/i)).toBeNull();
    expect(screen.queryByText(/Secure Call Passkey/i)).toBeNull();
    expect(screen.queryByText(/passkey/i)).toBeNull();
  });

  it('renders VIDEO_CALL_SCHEDULED banner without requesting passkey', async () => {
    mockSelect.mockResolvedValue({
      data: {
        id: 'kyc-app-1',
        user_id: 'test-owner-uuid-1234',
        store_name: 'Hyderabad Gear Hub',
        store_address_line1: 'Madhapur Main Road',
        status: 'VIDEO_CALL_SCHEDULED',
        video_call_scheduled_at: new Date().toISOString(),
        video_call_link: 'https://meet.google.com/abc-defg-hij',
      },
      error: null,
    });

    render(<OwnerKYCPage />);

    await waitFor(() => {
      expect(screen.getByText('Live Video Call Verification Scheduled!')).toBeDefined();
    });
    expect(screen.getByText(/scheduled video verification call/i)).toBeDefined();
    expect(screen.queryByText(/passkey/i)).toBeNull();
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
      expect(screen.getAllByText(/Next: GST Declaration/i).length).toBeGreaterThan(0);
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
    const nextBtn = screen.getAllByText(/Next: GST Declaration/i)[0];
    fireEvent.submit(nextBtn.closest('form')!);

    await waitFor(() => {
      expect(global.fetch).toHaveBeenCalledWith('/api/owner/kyc/draft', expect.anything());
      expect(mockPush).toHaveBeenCalledWith('/dashboard/kyc/gst');
    });
  });
});
