'use client';

import { useSearchParams, useRouter } from 'next/navigation';
import { useEffect, useState, Suspense } from 'react';
import Link from 'next/link';
import { Shield, CheckCircle2, Download, ArrowRight, Package, Calendar, IndianRupee, Copy } from 'lucide-react';
import { getBooking, triggerReceiptDownload } from '@/services/bookings';
import type { Booking } from '@/types';
import { formatDate } from '@/lib/utils';
import toast from 'react-hot-toast';

function PaymentSuccessContent() {
  const params = useSearchParams();
  const router = useRouter();
  const bookingId = params.get('bookingId') || '';
  
  const [booking, setBooking] = useState<Booking | null>(null);
  const [loading, setLoading] = useState(true);
  const [downloading, setDownloading] = useState(false);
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

  const handleDownloadReceipt = async () => {
    if (!bookingId) return;
    try {
      setDownloading(true);
      await triggerReceiptDownload(bookingId);
      toast.success('Receipt download started');
    } catch (err) {
      toast.error('Failed to download receipt');
    } finally {
      setDownloading(false);
    }
  };

  if (loading) {
    return (
      <div className="min-h-screen bg-[#f9fafb] flex items-center justify-center">
        <div className="w-10 h-10 rounded-full border-4 border-[#4f46e5]/20 border-t-[#4f46e5] animate-spin" />
      </div>
    );
  }

  return (
    <div className="min-h-screen bg-[#f8fafc] flex flex-col relative">
      {showConfetti && (
        <canvas
          id="confetti-canvas"
          className="fixed inset-0 pointer-events-none z-50 w-full h-full"
        />
      )}
      <nav className="bg-card border-b border-[#e2e8f0] sticky top-0 z-20">
        <div className="max-w-5xl mx-auto px-4 h-16 flex items-center justify-between">
          <Link href="/" className="flex items-center gap-2 font-bold text-xl text-[#0f172a]">
            <div className="w-8 h-8 bg-[#4f46e5] rounded-lg flex items-center justify-center text-white text-xs font-black shadow-sm">G</div>
            GoRentls
          </Link>
          <Link href="/dashboard/bookings" className="text-sm font-medium text-[#64748b] hover:text-[#4f46e5] transition-colors">
            My Bookings
          </Link>
        </div>
      </nav>

      <main className="flex-1 max-w-3xl mx-auto w-full px-4 py-12 md:py-20">
        <div className="bg-card rounded-3xl shadow-xl shadow-slate-200/50 border border-border overflow-hidden">
          {/* Header Section */}
          <div className="bg-[#eef2ff] px-8 py-10 text-center border-b border-red-50">
            <div className="w-20 h-20 bg-card rounded-full flex items-center justify-center shadow-md mx-auto mb-6 ring-8 ring-indigo-50">
              <CheckCircle2 className="w-12 h-12 text-[#4f46e5]" />
            </div>
            <h1 className="text-3xl font-extrabold text-[#0f172a] mb-2">Payment Successful!</h1>
            <p className="text-[#4338ca] font-medium">Your rental is now confirmed and secured in escrow.</p>
          </div>

          <div className="p-8 md:p-10">
            {booking ? (
              <div className="space-y-8">
                {/* Booking Summary */}
                <div className="flex gap-6 items-start pb-8 border-b border-border">
                  <div className="w-28 h-24 bg-subtle rounded-2xl overflow-hidden flex-shrink-0 relative">
                    {(() => {
                      const imageUrl = booking.listing?.listing_images?.[0]?.image_url || booking.listing?.images?.[0];
                      if (imageUrl) {
                        return (
                          <img 
                            src={imageUrl} 
                            alt={booking.listing?.title} 
                            className="w-full h-full object-cover"
                            onError={(e) => {
                              (e.target as HTMLImageElement).style.display = 'none';
                              const parent = (e.target as HTMLImageElement).parentElement;
                              if (parent) {
                                const fallback = document.createElement('div');
                                fallback.className = 'w-full h-full flex items-center justify-center text-2xl bg-slate-100';
                                fallback.innerText = '📦';
                                parent.appendChild(fallback);
                              }
                            }}
                          />
                        );
                      }
                      return (
                        <div className="w-full h-full flex items-center justify-center text-2xl bg-slate-100">📦</div>
                      );
                    })()}
                  </div>
                  <div className="flex-1 min-w-0">
                    <h2 className="text-xl font-bold text-[#0f172a] truncate">{booking.listing?.title}</h2>
                    <div className="grid grid-cols-1 md:grid-cols-2 gap-x-4 gap-y-2 mt-3">
                      <div className="flex items-center text-sm text-[#64748b]">
                        <Calendar className="w-4 h-4 mr-2 text-[#4f46e5]" />
                        {formatDate(booking.startDate)} - {formatDate(booking.endDate)}
                      </div>
                      <div className="flex items-center text-sm text-[#64748b]">
                        <IndianRupee className="w-4 h-4 mr-2 text-[#4f46e5]" />
                        Total Paid: <span className="ml-1 font-bold text-[#0f172a]">₹{booking.totalAmount.toLocaleString()}</span>
                      </div>
                    </div>
                  </div>
                </div>

                {/* Actions */}
                <div className="grid grid-cols-1 md:grid-cols-2 gap-4">
                  <button
                    onClick={handleDownloadReceipt}
                    disabled={downloading}
                    className="flex items-center justify-center gap-2 px-6 py-4 bg-[#0f172a] text-white font-bold rounded-2xl hover:bg-[#1e293b] transition-all shadow-lg shadow-slate-200 disabled:opacity-70 group"
                  >
                    {downloading ? (
                      <div className="w-5 h-5 border-2 border-white/30 border-t-white rounded-full animate-spin" />
                    ) : (
                      <Download className="w-5 h-5 group-hover:-translate-y-0.5 transition-transform" />
                    )}
                    Download Receipt
                  </button>
                  <Link
                    href="/dashboard/bookings"
                    className="flex items-center justify-center gap-2 px-6 py-4 bg-card border-2 border-[#e2e8f0] text-[#0f172a] font-bold rounded-2xl hover:border-[#4f46e5] hover:text-[#4f46e5] transition-all group"
                  >
                    Go to My Bookings
                    <ArrowRight className="w-5 h-5 group-hover:translate-x-0.5 transition-transform" />
                  </Link>
                </div>
              </div>
            ) : (
              <div className="text-center py-10">
                <p className="text-muted mb-6">Booking details not available.</p>
                <Link href="/dashboard" className="text-[#4f46e5] font-bold hover:underline">
                  Return to Dashboard
                </Link>
              </div>
            )}

            {/* Security Footnote */}
            <div className="mt-12 pt-8 border-t border-border flex items-center justify-center gap-3 text-[#94a3b8] text-xs font-medium uppercase tracking-wider">
              <Shield className="w-4 h-4" />
              Secured Escrow Payment · GoRentls Trust & Safety
            </div>
          </div>
        </div>

        <div className="mt-8 flex items-center justify-center gap-2 text-sm text-slate-500">
          <span>Booking Reference:</span>
          <code className="bg-slate-100 dark:bg-slate-800 border border-slate-200 dark:border-slate-700 px-2.5 py-1 rounded text-xs font-mono truncate max-w-[200px] font-bold text-slate-800 dark:text-slate-200">
            {bookingId}
          </code>
          <button 
            onClick={() => {
              navigator.clipboard.writeText(bookingId);
              toast.success('Reference copied to clipboard!');
            }}
            className="p-1.5 hover:bg-slate-200 dark:hover:bg-slate-800 rounded-lg text-slate-400 hover:text-slate-600 transition-colors"
            title="Copy Reference"
          >
            <Copy className="w-3.5 h-3.5" />
          </button>
        </div>
      </main>
    </div>
  );
}

export default function PaymentSuccessPage() {
  return (
    <Suspense fallback={
      <div className="min-h-screen bg-[#f8fafc] flex items-center justify-center">
        <div className="w-10 h-10 rounded-full border-4 border-[#4f46e5]/20 border-t-[#4f46e5] animate-spin" />
      </div>
    }>
      <PaymentSuccessContent />
    </Suspense>
  );
}
