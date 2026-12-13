'use client';

import { useSearchParams } from 'next/navigation';
import { useEffect, useState, Suspense } from 'react';
import Link from 'next/link';
import { Shield, CheckCircle2, ArrowRight, Calendar, IndianRupee, Copy, PackageCheck, IdCard, KeyRound } from 'lucide-react';
import { getBooking } from '@/services/bookings';
import type { Booking } from '@/types';
import { formatDate } from '@/lib/utils';
import toast from 'react-hot-toast';
import { InvoiceDownloadButton } from '@/components/InvoiceDownloadButton';
import { invalidateSwrCache } from '@/lib/swrCache';

function PaymentSuccessContent() {
  const params = useSearchParams();
  const bookingId = params.get('bookingId') || '';
  
  const [booking, setBooking] = useState<Booking | null>(null);
  const [loading, setLoading] = useState(true);
  const [showConfetti, setShowConfetti] = useState(true);

  useEffect(() => {
    if (loading || !showConfetti) return;
    
    const canvas = document.getElementById('confetti-canvas') as HTMLCanvasElement;
    if (!canvas) return;

    const ctx = canvas.getContext('2d');
    if (!ctx) return;

    let animationFrameId: number;
    let width = (canvas.width = window.innerWidth);
    let height = (canvas.height = window.innerHeight);

    const handleResize = () => {
      width = canvas.width = window.innerWidth;
      height = canvas.height = window.innerHeight;
    };
    window.addEventListener('resize', handleResize);

    const colors = ['#4f46e5', '#3b82f6', '#10b981', '#f59e0b', '#ef4444', '#ec4899'];
    const particles = Array.from({ length: 150 }).map(() => ({
      x: Math.random() * width,
      y: Math.random() * -height - 20,
      r: Math.random() * 6 + 4,
      d: Math.random() * height,
      color: colors[Math.floor(Math.random() * colors.length)],
      tilt: Math.random() * 10 - 5,
      tiltAngleIncremental: Math.random() * 0.07 + 0.02,
      tiltAngle: 0,
    }));

    const draw = () => {
      ctx.clearRect(0, 0, width, height);
      let activeParticles = 0;

      particles.forEach((p, idx) => {
        p.tiltAngle += p.tiltAngleIncremental;
        p.y += (Math.cos(p.d) + 3 + p.r / 2) / 2;
        p.x += Math.sin(p.tiltAngle);
        p.tilt = Math.sin(p.tiltAngle - idx / 3) * 15;

        if (p.y <= height) {
          activeParticles++;
        }

        ctx.beginPath();
        ctx.lineWidth = p.r;
        ctx.strokeStyle = p.color;
        ctx.moveTo(p.x + p.tilt + p.r / 2, p.y);
        ctx.lineTo(p.x + p.tilt, p.y + p.tilt + p.r / 2);
        ctx.stroke();
      });

      if (activeParticles > 0) {
        animationFrameId = requestAnimationFrame(draw);
      } else {
        setShowConfetti(false);
      }
    };

    draw();

    return () => {
      window.removeEventListener('resize', handleResize);
      cancelAnimationFrame(animationFrameId);
    };
  }, [loading, showConfetti]);

  useEffect(() => {
    invalidateSwrCache('renter-bookings:');
    if (!bookingId) {
      setLoading(false);
      return;
    }

    let active = true;
    let retryCount = 0;
    let timerId: ReturnType<typeof setTimeout> | null = null;
    const maxRetries = 8; // Total ~20 seconds of polling to safely handle backend cold starts or webhook delivery delays
    
    const fetchBooking = async () => {
      try {
        const data = await getBooking(bookingId);
        if (!active) return;
        setBooking(data);
        
        // Stop polling as soon as we have a payment ID or payment/booking status confirms capturing
        const isPaid = 
          data.razorpayPaymentId || 
          data.paymentStatus === 'CAPTURED' || 
          data.paymentStatus === 'COMPLETED' || 
          data.status === 'CONFIRMED' || 
          data.status === 'PENDING';

        if (isPaid || retryCount >= maxRetries) {
          setLoading(false);
          return;
        }

        // Webhook might be slow, try again in 2.5 seconds
        retryCount++;
        timerId = setTimeout(fetchBooking, 2500);
      } catch (err) {
        console.error('Failed to load booking details:', err);
        if (!active) return;
        if (retryCount >= maxRetries) {
          toast.error('Failed to load booking details');
          setLoading(false);
        } else {
          retryCount++;
          timerId = setTimeout(fetchBooking, 2500);
        }
      }
    };

    fetchBooking();

    return () => {
      active = false;
      if (timerId) {
        clearTimeout(timerId);
      }
    };
  }, [bookingId]);

  if (loading) {
    return (
      <div className="min-h-dvh bg-surface-subtle flex items-center justify-center">
        <div className="w-10 h-10 rounded-full border-4 border-brand-primary/20 border-t-brand-primary animate-spin" />
      </div>
    );
  }

  return (
    <div className="min-h-dvh bg-surface-subtle flex flex-col relative">
      {showConfetti && (
        <canvas
          id="confetti-canvas"
          className="fixed inset-0 pointer-events-none z-50 w-full h-full"
        />
      )}
      <nav className="bg-surface-lowest border-b border-border-subtle sticky top-0 z-20">
        <div className="max-w-5xl mx-auto px-4 h-16 flex items-center justify-between">
          <Link href="/" className="flex items-center gap-2 font-bold text-xl text-text-primary">
            <div className="w-8 h-8 bg-brand-primary rounded-lg flex items-center justify-center text-white text-xs font-black shadow-sm">G</div>
            GoRentls
          </Link>
          <Link href="/my-rentals" className="text-sm font-medium text-text-secondary hover:text-brand-primary transition-colors">
            My Rentals
          </Link>
        </div>
      </nav>

      <main className="flex-1 max-w-3xl mx-auto w-full px-4 py-12 md:py-20">
        <div className="bg-surface-lowest rounded-3xl shadow-xl border border-border-subtle overflow-hidden">
          {/* Header Section */}
          <div className="bg-indigo-50/70 dark:bg-indigo-950/30 px-8 py-10 text-center border-b border-border-subtle">
            <div className="w-20 h-20 bg-surface-lowest rounded-full flex items-center justify-center shadow-md mx-auto mb-6 ring-8 ring-indigo-50 dark:ring-indigo-950/50">
              <CheckCircle2 className="w-12 h-12 text-emerald-600 dark:text-emerald-400" />
            </div>
            <h1 className="text-3xl font-extrabold text-text-primary mb-2">Payment Successful!</h1>
            <p className="text-brand-primary font-medium">Your booking token is confirmed and your travel dates are reserved.</p>
          </div>

          <div className="p-8 md:p-10">
            {booking ? (
              <div className="space-y-8">
                {/* Booking Summary */}
                <div className="flex gap-6 items-start pb-8 border-b border-border-subtle">
                  <div className="w-28 h-24 bg-surface-subtle rounded-2xl overflow-hidden flex-shrink-0 relative">
                    {(() => {
                      const imageUrl = booking.listing?.listing_images?.[0]?.image_url || booking.listing?.images?.[0];
                      if (imageUrl) {
                        return (
                          <img 
                            src={imageUrl} 
                            alt={booking.listing?.title || 'Booked vehicle image'} 
                            className="w-full h-full object-cover"
                            onError={(e) => {
                              (e.target as HTMLImageElement).style.display = 'none';
                              const parent = (e.target as HTMLImageElement).parentElement;
                              if (parent) {
                                const fallback = document.createElement('div');
                                fallback.className = 'w-full h-full flex items-center justify-center text-2xl bg-surface-subtle';
                                fallback.innerText = '📦';
                                parent.appendChild(fallback);
                              }
                            }}
                          />
                        );
                      }
                      return (
                        <div className="w-full h-full flex items-center justify-center text-2xl bg-surface-subtle">📦</div>
                      );
                    })()}
                  </div>
                  <div className="flex-1 min-w-0">
                    <h2 className="text-xl font-bold text-text-primary truncate">{booking.listing?.title}</h2>
                    <div className="grid grid-cols-1 md:grid-cols-2 gap-x-4 gap-y-2 mt-3">
                      <div className="flex items-center text-sm text-text-secondary">
                        <Calendar className="w-4 h-4 mr-2 text-brand-primary" />
                        {formatDate(booking.startDate)} - {formatDate(booking.endDate)}
                      </div>
                      <div className="flex items-center text-sm text-text-secondary">
                        <IndianRupee className="w-4 h-4 mr-2 text-brand-primary" />
                        Total Paid: <span className="ml-1 font-bold text-text-primary">₹{booking.totalAmount.toLocaleString('en-IN')}</span>
                      </div>
                    </div>
                  </div>
                </div>

                {/* What Happens Next Pickup Steps */}
                <div className="rounded-2xl border border-border-subtle bg-surface-subtle p-5 sm:p-6 space-y-4">
                  <h3 className="text-sm font-bold uppercase tracking-wider text-text-primary">
                    What Happens Next
                  </h3>
                  <div className="grid grid-cols-1 sm:grid-cols-3 gap-4">
                    <div className="flex items-start gap-3">
                      <div className="w-8 h-8 rounded-xl bg-brand-primary/10 text-brand-primary flex items-center justify-center shrink-0">
                        <PackageCheck className="w-4 h-4" aria-hidden="true" />
                      </div>
                      <div>
                        <p className="text-xs font-bold text-text-primary">1. Operator Dispatch</p>
                        <p className="text-xs text-text-secondary mt-0.5">Fleet operator confirms exact pickup coordinates and vehicle readiness.</p>
                      </div>
                    </div>
                    <div className="flex items-start gap-3">
                      <div className="w-8 h-8 rounded-xl bg-brand-primary/10 text-brand-primary flex items-center justify-center shrink-0">
                        <IdCard className="w-4 h-4" aria-hidden="true" />
                      </div>
                      <div>
                        <p className="text-xs font-bold text-text-primary">2. Bring Valid ID</p>
                        <p className="text-xs text-text-secondary mt-0.5">Carry your valid Govt ID and original Driving Licence (for Self-Drive) at handover.</p>
                      </div>
                    </div>
                    <div className="flex items-start gap-3">
                      <div className="w-8 h-8 rounded-xl bg-brand-primary/10 text-brand-primary flex items-center justify-center shrink-0">
                        <KeyRound className="w-4 h-4" aria-hidden="true" />
                      </div>
                      <div>
                        <p className="text-xs font-bold text-text-primary">3. Counter Settlement</p>
                        <p className="text-xs text-text-secondary mt-0.5">Inspect condition together and pay any remaining charter balance at the counter.</p>
                      </div>
                    </div>
                  </div>
                </div>

                {/* Actions */}
                <div className="grid grid-cols-1 md:grid-cols-2 gap-4">
                  <InvoiceDownloadButton
                    booking={booking}
                    className="flex items-center justify-center gap-2 px-6 py-4 bg-text-primary text-text-inverse font-bold rounded-2xl hover:opacity-90 active:scale-[0.98] transition-all shadow-lg disabled:opacity-70 group cursor-pointer min-h-[52px]"
                    buttonText="Download Invoice"
                    loadingText="Generating PDF..."
                  />
                  <Link
                    href="/my-rentals"
                    className="flex items-center justify-center gap-2 px-6 py-4 bg-surface-lowest border-2 border-border-subtle text-text-primary font-bold rounded-2xl hover:border-brand-primary hover:text-brand-primary transition-all group min-h-[52px]"
                  >
                    Go to My Rentals
                    <ArrowRight className="w-5 h-5 group-hover:translate-x-0.5 transition-transform" />
                  </Link>
                </div>
              </div>
            ) : (
              <div className="text-center py-10">
                <p className="text-text-muted mb-6">Booking details not available.</p>
                <Link href="/dashboard" className="text-brand-primary font-bold hover:underline">
                  Return to Dashboard
                </Link>
              </div>
            )}

            {/* Security Footnote */}
            <div className="mt-12 pt-8 border-t border-border-subtle flex items-center justify-center gap-3 text-text-muted text-xs font-medium uppercase tracking-wider">
              <Shield className="w-4 h-4" />
              Verified Razorpay Booking Token · GoRentls Trust &amp; Safety
            </div>
          </div>
        </div>

        {bookingId && (
          <div className="mt-8 flex items-center justify-center gap-2 text-sm text-text-secondary">
            <span>Booking Reference:</span>
            <code className="bg-surface-lowest border border-border-subtle px-2.5 py-1 rounded text-xs font-mono truncate max-w-[200px] font-bold text-text-primary">
              {bookingId}
            </code>
            <button
              type="button"
              onClick={async () => {
                try {
                  await navigator.clipboard.writeText(bookingId);
                  toast.success('Reference copied to clipboard!');
                } catch {
                  toast.error('Unable to copy reference');
                }
              }}
              className="p-1.5 hover:bg-surface-hover rounded-lg text-text-muted hover:text-text-primary transition-colors min-h-[36px] min-w-[36px] inline-flex items-center justify-center"
              title="Copy Reference"
              aria-label="Copy Booking Reference"
            >
              <Copy className="w-3.5 h-3.5" />
            </button>
          </div>
        )}
      </main>
    </div>
  );
}

export default function PaymentSuccessPage() {
  return (
    <Suspense fallback={
      <div className="min-h-dvh bg-surface-subtle flex items-center justify-center">
        <div className="w-10 h-10 rounded-full border-4 border-brand-primary/20 border-t-brand-primary animate-spin" />
      </div>
    }>
      <PaymentSuccessContent />
    </Suspense>
  );
}
