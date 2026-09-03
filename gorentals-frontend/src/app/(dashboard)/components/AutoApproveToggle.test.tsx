import React from 'react'
import { describe, it, expect, vi, beforeEach } from 'vitest'
import { render, screen, fireEvent, waitFor, cleanup } from '@testing-library/react'
import { AutoApproveToggle } from './AutoApproveToggle'
import { updateAutoApproveAction } from '@/app/actions/settings'
import { toast } from 'react-hot-toast'
import { afterEach } from 'vitest'

// Mock updateAutoApproveAction
vi.mock('@/app/actions/settings', () => ({
  updateAutoApproveAction: vi.fn(),
}))

// Mock react-hot-toast
vi.mock('react-hot-toast', () => ({
  toast: {
    success: vi.fn(),
    error: vi.fn(),
  },
}))

describe('AutoApproveToggle Component Tests', () => {
  beforeEach(() => {
    vi.clearAllMocks()
  })

  afterEach(() => {
    cleanup()
  })

  it('renders correctly with initialState=false (Manual Review)', () => {
    render(<AutoApproveToggle initialState={false} userId="user-1" isVerified={true} />)

    const toggle = screen.getByRole('switch', { name: /instant booking toggle/i })
    expect(toggle).toBeDefined()
    expect(toggle.getAttribute('aria-checked')).toBe('false')
    expect(screen.getByText('Manual Review')).toBeDefined()
    expect(screen.getByText('Instant Auto')).toBeDefined()
  })

  it('renders correctly with initialState=true (Instant Auto)', () => {
    render(<AutoApproveToggle initialState={true} userId="user-1" isVerified={true} />)

    const toggle = screen.getByRole('switch', { name: /instant booking toggle/i })
    expect(toggle.getAttribute('aria-checked')).toBe('true')
  })

  it('blocks mutation and shows KYC guidance when unverified', () => {
    render(<AutoApproveToggle initialState={false} userId="user-1" isVerified={false} />)

    const toggle = screen.getByRole('switch', { name: /instant booking toggle/i })
    expect(toggle.getAttribute('aria-disabled')).toBe('true')
    expect(toggle.hasAttribute('disabled')).toBe(true)
    expect(screen.getByText(/Complete store verification to activate instant booking/i)).toBeDefined()
    expect(updateAutoApproveAction).not.toHaveBeenCalled()
    expect(toggle.getAttribute('aria-checked')).toBe('false')
  })

  it('optimistically enables instant booking and displays success toast on mutation success', async () => {
    vi.mocked(updateAutoApproveAction).mockResolvedValueOnce({ success: true, autoApprove: true })

    render(<AutoApproveToggle initialState={false} userId="user-1" isVerified={true} />)

    const toggle = screen.getByRole('switch', { name: /instant booking toggle/i })
    expect(toggle.getAttribute('aria-checked')).toBe('false')

    fireEvent.click(toggle)

    // Immediate optimistic state change
    expect(toggle.getAttribute('aria-checked')).toBe('true')

    await waitFor(() => {
      expect(updateAutoApproveAction).toHaveBeenCalledWith(true)
      expect(toast.success).toHaveBeenCalledWith(
        'Instant Booking Enabled. All incoming requests will be approved instantly.'
      )
    })
  })

  it('optimistically disables instant booking and displays success toast on mutation success', async () => {
    vi.mocked(updateAutoApproveAction).mockResolvedValueOnce({ success: true, autoApprove: false })

    render(<AutoApproveToggle initialState={true} userId="user-1" isVerified={true} />)

    const toggle = screen.getByRole('switch', { name: /instant booking toggle/i })
    expect(toggle.getAttribute('aria-checked')).toBe('true')

    fireEvent.click(toggle)

    expect(toggle.getAttribute('aria-checked')).toBe('false')

    await waitFor(() => {
      expect(updateAutoApproveAction).toHaveBeenCalledWith(false)
      expect(toast.success).toHaveBeenCalledWith(
        'Manual Booking Enabled. You will review all requests manually.'
      )
    })
  })

  it('rolls back state to original value and displays error toast when mutation fails', async () => {
    vi.mocked(updateAutoApproveAction).mockResolvedValueOnce({
      error: 'UPDATE_FAILED',
      message: 'Failed to update instant booking preference. Retry available.',
    })

    render(<AutoApproveToggle initialState={false} userId="user-1" isVerified={true} />)

    const toggle = screen.getByRole('switch', { name: /instant booking toggle/i })
    expect(toggle.getAttribute('aria-checked')).toBe('false')

    fireEvent.click(toggle)

    // Optimistically flipped to true
    expect(toggle.getAttribute('aria-checked')).toBe('true')

    // After action rejects, state rolls back to false
    await waitFor(() => {
      expect(toggle.getAttribute('aria-checked')).toBe('false')
      expect(toast.error).toHaveBeenCalledWith(
        'Failed to update instant booking preference. Retry available.'
      )
    })
  })

  it('rolls back state when action throws an unexpected exception', async () => {
    vi.mocked(updateAutoApproveAction).mockRejectedValueOnce(new Error('Network error'))

    render(<AutoApproveToggle initialState={true} userId="user-1" isVerified={true} />)

    const toggle = screen.getByRole('switch', { name: /instant booking toggle/i })
    expect(toggle.getAttribute('aria-checked')).toBe('true')

    fireEvent.click(toggle)

    // Optimistically flipped to false
    expect(toggle.getAttribute('aria-checked')).toBe('false')

    // After action error, state rolls back to true
    await waitFor(() => {
      expect(toggle.getAttribute('aria-checked')).toBe('true')
      expect(toast.error).toHaveBeenCalledWith('Network error')
    })
  })
})
