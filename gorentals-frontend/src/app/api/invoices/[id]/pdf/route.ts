import { NextRequest, NextResponse } from 'next/server';
import { renderToBuffer } from '@react-pdf/renderer';
import React from 'react';
import { InvoicePdfDocument } from '@/components/pdf/InvoicePdfDocument';
import { getBooking } from '@/services/bookings';
import { formatInvoiceBookingData } from '@/utils/downloadInvoice';

export async function GET(
  _request: NextRequest,
  { params }: { params: Promise<{ id: string }> | { id: string } }
) {
  try {
    const resolvedParams = await params;
    const bookingId = resolvedParams?.id;

    if (!bookingId) {
      return NextResponse.json({ error: 'Booking ID is required' }, { status: 400 });
    }

    const booking = await getBooking(bookingId);
    if (!booking) {
      return NextResponse.json({ error: 'Booking not found' }, { status: 404 });
    }

    const invoiceData = formatInvoiceBookingData(booking);
    const pdfBuffer = await renderToBuffer(
      React.createElement(InvoicePdfDocument, { data: invoiceData }) as any
    );

    return new NextResponse(new Uint8Array(pdfBuffer), {
      status: 200,
      headers: {
        'Content-Type': 'application/pdf',
        'Content-Disposition': `attachment; filename="GoRentls_Invoice_${bookingId}.pdf"`,
        'Content-Length': String(pdfBuffer.byteLength),
        'Cache-Control': 'private, no-cache, no-store, must-revalidate',
      },
    });
  } catch (error: any) {
    console.error('[API /api/invoices/[id]/pdf] Error generating PDF:', error);
    return NextResponse.json(
      { error: error?.message || 'Failed to generate invoice PDF' },
      { status: 500 }
    );
  }
}
