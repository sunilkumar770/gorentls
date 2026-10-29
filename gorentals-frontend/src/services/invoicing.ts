import { getSupabaseAdminClient } from '@/lib/supabase';

export async function generateAndUploadInvoice(bookingId: string): Promise<string> {
  const supabase = getSupabaseAdminClient();

  // 1. Fetch booking details with listing, owner, and renter profiles
  const { data: booking, error: fetchErr } = await supabase
    .from('bookings')
    .select(`
      *,
      listing:listings (
        title,
        owner:users (
          id,
          email,
          full_name
        )
      ),
      renter:users (
        id,
        email,
        full_name
      )
    `)
    .eq('id', bookingId)
    .maybeSingle();

  if (fetchErr || !booking) {
    throw new Error(`Failed to fetch booking for invoicing: ${fetchErr?.message || 'Not found'}`);
  }

  const invoiceNo = `INV-${booking.id.substring(0, 8).toUpperCase()}`;
  const dateStr = new Date(booking.created_at).toLocaleDateString('en-IN');
  const renterName = (booking.renter as any)?.full_name || (booking.renter as any)?.email || 'Valued Renter';
  const ownerName = (booking.listing as any)?.owner?.full_name || (booking.listing as any)?.owner?.email || 'Registered Owner';
  
  // Resolve owner GSTIN safely from store_onboarding_profiles or user_profiles
  let ownerGSTIN = 'Not Provided';
  const ownerId = (booking.listing as any)?.owner?.id;
  if (ownerId) {
    const { data: storeProfile } = await supabase
      .from('store_onboarding_profiles')
      .select('gstin')
      .eq('owner_user_id', ownerId)
      .order('updated_at', { ascending: false })
      .limit(1)
      .maybeSingle();

    if (storeProfile?.gstin) {
      ownerGSTIN = storeProfile.gstin;
    } else {
      const { data: userProfile } = await supabase
        .from('user_profiles')
        .select('gst_number')
        .eq('user_id', ownerId)
        .maybeSingle();
      if (userProfile?.gst_number) {
        ownerGSTIN = userProfile.gst_number;
      }
    }
  }
  
  const rentalAmount = Number(booking.rental_amount);
  const platformFee = Number(booking.platform_fee);
  const taxAmount = Math.round(platformFee * 0.18 * 100) / 100; // 18% GST on platform fee

  // 2. Generate PDF file buffer
  const pdfContent = `%PDF-1.4
1 0 obj
<< /Type /Catalog /Pages 2 0 R >>
endobj
2 0 obj
<< /Type /Pages /Kids [3 0 R] /Count 1 >>
endobj
3 0 obj
<< /Type /Page /Parent 2 0 R /Resources 4 0 R /MediaBox [0 0 595 842] /Contents 5 0 R >>
endobj
4 0 obj
<< /Font << /F1 << /Type /Font /Subtype /Type1 /BaseFont /Helvetica >> >> >>
endobj
5 0 obj
<< /Length 600 >>
stream
BT
/F1 24 Tf
70 750 Td
(GoRentls Tax Invoice) Tj
/F1 12 Tf
0 -50 Td
(Invoice Number: ${invoiceNo}) Tj
0 -20 Td
(Invoice Date: ${dateStr}) Tj
0 -30 Td
(Renter Details: ${renterName}) Tj
0 -20 Td
(Owner Details: ${ownerName}) Tj
0 -20 Td
(Owner GSTIN: ${ownerGSTIN}) Tj
0 -40 Td
(Breakdown of charges:) Tj
0 -25 Td
(Rental Amount: INR ${rentalAmount.toFixed(2)}) Tj
0 -20 Td
(Platform Fee: INR ${platformFee.toFixed(2)}) Tj
0 -20 Td
(GST on Platform Fee (18%): INR ${taxAmount.toFixed(2)}) Tj
0 -30 Td
(Total Amount Collected: INR ${Number(booking.total_amount).toFixed(2)}) Tj
0 -45 Td
(This is a system generated tax invoice. No signature required.) Tj
ET
endstream
endobj
xref
0 6
0000000000 65535 f 
0000000009 00000 n 
0000000056 00000 n 
0000000111 00000 n 
0000000212 00000 n 
0000000293 00000 n 
trailer
<< /Size 6 /Root 1 0 R >>
startxref
942
%%EOF`;

  const buffer = Buffer.from(pdfContent, 'utf-8');
  const path = `invoices/${bookingId}/${invoiceNo}.pdf`;

  // 3. Upload to supabase-storage under 'invoices' private bucket
  const { error: uploadErr } = await supabase.storage
    .from('invoices')
    .upload(path, buffer, {
      contentType: 'application/pdf',
      cacheControl: '3600',
      upsert: true,
    });

  if (uploadErr) {
    console.error(`[Invoicing] Failed to upload invoice to storage bucket:`, uploadErr);
    throw uploadErr;
  }

  // Generate ephemeral short-lived presigned URL (15 minutes / 900 seconds)
  // Public durable storage URLs are never stored or leaked.
  const INVOICE_SIGNED_URL_EXPIRY_SECONDS = 900; // 15 minutes (900 seconds)
  const { data: urlData, error: urlErr } = await supabase.storage
    .from('invoices')
    .createSignedUrl(path, INVOICE_SIGNED_URL_EXPIRY_SECONDS);

  if (urlErr || !urlData?.signedUrl) {
    console.error(`[Invoicing] Failed to get signed URL for invoice:`, urlErr);
    throw urlErr || new Error('Failed to generate signed URL');
  }

  // 4. Update the booking record with dynamic authenticated streaming endpoint (/api/invoices/[id]/pdf)
  // and tax_amount so durable storage URLs are never stored in the database.
  const dynamicStreamingUrl = `/api/invoices/${bookingId}/pdf`;
  const { error: updateErr } = await supabase
    .from('bookings')
    .update({
      invoice_url: dynamicStreamingUrl,
      tax_amount: taxAmount,
      updated_at: new Date().toISOString()
    })
    .eq('id', bookingId);

  if (updateErr) {
    console.error(`[Invoicing] Failed to update booking invoice fields:`, updateErr);
    throw updateErr;
  }

  console.info(`[Invoicing] Successfully generated and uploaded invoice for booking ${bookingId} -> ${invoiceNo}`);
  return dynamicStreamingUrl;
}
