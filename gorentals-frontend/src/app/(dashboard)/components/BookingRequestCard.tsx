'use client'

import { useState } from 'react'
import { useRouter } from 'next/navigation'
import { Card } from '@/components/ui/Card'
import { Typography } from '@/components/ui/Typography'
import { Button } from '@/components/ui/Button'
import { toast } from 'react-hot-toast'
import { Loader2, Check, X } from 'lucide-react'
import { supabase } from '@/lib/supabase'

interface BookingRequestCardProps {
  booking: any
}

export function BookingRequestCard({ booking }: BookingRequestCardProps) {
  const router = useRouter()
  const [processingAction, setProcessingAction] = useState<'CONFIRMED' | 'CANCELLED' | null>(null)

  const handleAction = async (action: 'CONFIRMED' | 'CANCELLED') => {
    setProcessingAction(action)
    try {
      const { data: bookingDetails, error: fetchErr } = await supabase
        .from('bookings')
        .select('*, listings(title)')
        .eq('id', booking.id)
        .single()

      if (fetchErr || !bookingDetails) {
        toast.error('Booking request not found')
        return
      }

      const nextStatus = action === 'CONFIRMED' ? 'CONFIRMED' : 'CANCELLED'
      const { error: updateErr } = await supabase
        .from('bookings')
        .update({
          status: nextStatus,
          booking_status: nextStatus,
          updated_at: new Date().toISOString()
        })
        .eq('id', booking.id)

      if (updateErr) {
        toast.error(updateErr.message || 'Failed to update booking status')
        return
      }

      // Create notification for renter
      await supabase
        .from('notifications')
        .insert({
          user_id: bookingDetails.renter_id,
          title: action === 'CONFIRMED' ? 'Booking Request Approved' : 'Booking Request Declined',
          message: action === 'CONFIRMED'
            ? `Your booking request for "${bookingDetails.listings?.title}" has been approved.`
            : `Your booking request for "${bookingDetails.listings?.title}" was declined.`,
          type: 'SYSTEM',
          is_read: false,
          created_at: new Date().toISOString()
        })

      toast.success(action === 'CONFIRMED' ? 'Booking accepted!' : 'Booking declined')
      router.refresh() // Trigger real-time Server Component data re-validation!
    } catch (err) {
      toast.error('Connection error')
    } finally {
      setProcessingAction(null)
    }
  }

  return (
    <Card variant="bordered" className="flex flex-col sm:flex-row sm:items-center gap-4 p-5 hover:bg-surface-subtle transition-all group">
      <div className="flex-1 min-w-0">
        <Typography variant="body-md" className="font-bold text-black dark:text-white">
          {booking.renter?.fullName ?? 'Customer'} wants {booking.listing?.title}
        </Typography>
        <Typography variant="body-xs" className="mt-1 text-slate-600 dark:text-slate-400">
          {new Date(booking.startDate).toLocaleDateString('en-IN', { day: 'numeric', month: 'short' })} –{' '}
          {new Date(booking.endDate).toLocaleDateString('en-IN', { day: 'numeric', month: 'short', year: 'numeric' })}
          {' · '} <span className="font-bold text-black dark:text-white">₹{booking.totalAmount?.toLocaleString('en-IN')}</span>
        </Typography>
      </div>
      <div className="flex gap-2 shrink-0">
        <Button
          variant="success"
          size="sm"
          className="flex-1 sm:flex-none flex items-center justify-center gap-1.5 min-h-[36px]"
          onClick={() => handleAction('CONFIRMED')}
          disabled={processingAction !== null}
        >
          {processingAction === 'CONFIRMED' ? (
            <Loader2 className="w-3.5 h-3.5 animate-spin" />
          ) : (
            <Check className="w-3.5 h-3.5" />
          )}
          Accept
        </Button>
        <Button
          variant="secondary"
          size="sm"
          className="flex-1 sm:flex-none flex items-center justify-center gap-1.5 min-h-[36px]"
          onClick={() => handleAction('CANCELLED')}
          disabled={processingAction !== null}
        >
          {processingAction === 'CANCELLED' ? (
            <Loader2 className="w-3.5 h-3.5 animate-spin" />
          ) : (
            <X className="w-3.5 h-3.5" />
          )}
          Decline
        </Button>
      </div>
    </Card>
  )
}
