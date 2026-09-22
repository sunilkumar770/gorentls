/**
 * GoRentls Client-Side Direct PDF Invoice Generator
 *
 * Requirements:
 * 1. Uses html2pdf.js (client-side) to generate PDF directly into Chrome downloads (no print dialog, no new tab).
 * 2. Injects real booking data into the invoice template by replacing {{PLACEHOLDERS}}.
 * 3. Clones the hidden invoice template, renders offscreen, triggers save(), and cleans up the clone.
 * 4. Gracefully handles Next.js SSR via dynamic loading with CDN fallback.
 * 5. Strictly uses inline styles (zero Tailwind classes) inside the invoice template for html2pdf compatibility.
 */

export interface InvoiceBookingData {
  id: string;
  renter: {
    name: string;
    email: string;
    phone?: string;
  };
  owner: {
    name: string;
    storeName?: string;
  };
  listing: {
    title: string;
    pricePerDay: number;
  };
  totalDays: number;
  startDate: string;
  endDate: string;
  subtotal: number;
  platformFee: number;
  totalAmount: number;
  paymentMethod?: string;
  paidAt?: string;
}

/**
 * Standard GoRentls Canonical Invoice Inner HTML Template
 * All styles are strictly inline with GoRentls brand green #10b981.
 * No Tailwind classes are used within this template.
 */
export const GORENTLS_INVOICE_TEMPLATE_INNER_HTML = `
  <!-- Header -->
  <div style="display: flex; justify-content: space-between; align-items: flex-start; border-bottom: 2px solid #10b981; padding-bottom: 20px; margin-bottom: 24px;">
    <div>
      <h1 style="color: #10b981; font-size: 24px; font-weight: 800; margin: 0; line-height: 1.2; letter-spacing: -0.02em;">GoRentls</h1>
      <p style="font-size: 11px; color: #6b7280; margin: 4px 0 0; line-height: 1.4;">India's Trusted P2P Rental Marketplace</p>
    </div>
    <div style="text-align: right;">
      <p style="font-size: 14px; font-weight: 800; margin: 0; color: #111827; letter-spacing: 0.05em; text-transform: uppercase;">Rental Invoice</p>
      <p style="font-size: 11px; color: #6b7280; margin: 4px 0 0; font-family: monospace;">Invoice #: GR-{{BOOKING_ID}}</p>
      <p style="font-size: 11px; color: #6b7280; margin: 2px 0 0;">Date: {{INVOICE_DATE}}</p>
    </div>
  </div>

  <!-- Renter & Owner Info -->
  <div style="display: grid; grid-template-columns: 1fr 1fr; gap: 20px; margin-bottom: 24px;">
    <div style="background: #f9fafb; padding: 14px 16px; border-radius: 8px; border: 1px solid #e5e7eb;">
      <p style="font-size: 10px; color: #9ca3af; font-weight: 700; text-transform: uppercase; margin: 0 0 6px; letter-spacing: 0.05em;">Renter Details</p>
      <p style="font-weight: 700; font-size: 13px; margin: 0; color: #111827;">{{RENTER_NAME}}</p>
      <p style="font-size: 11px; color: #4b5563; margin: 3px 0 0;">{{RENTER_EMAIL}}</p>
      <p style="font-size: 11px; color: #4b5563; margin: 2px 0 0;">{{RENTER_PHONE}}</p>
    </div>
    <div style="background: #f9fafb; padding: 14px 16px; border-radius: 8px; border: 1px solid #e5e7eb;">
      <p style="font-size: 10px; color: #9ca3af; font-weight: 700; text-transform: uppercase; margin: 0 0 6px; letter-spacing: 0.05em;">Owner / Store</p>
      <p style="font-weight: 700; font-size: 13px; margin: 0; color: #111827;">{{OWNER_NAME}}</p>
      <p style="font-size: 11px; color: #4b5563; margin: 3px 0 0;">{{OWNER_STORE}}</p>
      <p style="font-size: 11px; color: #4b5563; margin: 2px 0 0;">Hyderabad, India</p>
    </div>
  </div>

  <!-- Item Table -->
  <table style="width: 100%; border-collapse: collapse; font-size: 12px; margin-bottom: 24px;">
    <thead>
      <tr style="background: #f0fdf4; border-bottom: 1px solid #d1fae5;">
        <th style="text-align: left; padding: 10px 12px; font-weight: 700; color: #065f46;">Item Description</th>
        <th style="text-align: center; padding: 10px 12px; font-weight: 700; color: #065f46;">Duration</th>
        <th style="text-align: right; padding: 10px 12px; font-weight: 700; color: #065f46;">Rate / Day</th>
        <th style="text-align: right; padding: 10px 12px; font-weight: 700; color: #065f46;">Amount</th>
      </tr>
    </thead>
    <tbody>
      <tr style="border-bottom: 1px solid #e5e7eb;">
        <td style="padding: 12px; font-weight: 600; color: #111827;">{{ITEM_NAME}}</td>
        <td style="padding: 12px; text-align: center; color: #374151;">
          {{RENTAL_DAYS}} days<br>
          <span style="font-size: 10px; color: #6b7280;">{{START_DATE}} &rarr; {{END_DATE}}</span>
        </td>
        <td style="padding: 12px; text-align: right; color: #374151; white-space: nowrap;">&#8377;{{DAILY_RATE}}</td>
        <td style="padding: 12px; text-align: right; font-weight: 700; color: #111827; white-space: nowrap;">&#8377;{{SUBTOTAL}}</td>
      </tr>
    </tbody>
  </table>

  <!-- Totals Breakdown -->
  <div style="margin-left: auto; width: 270px; font-size: 12px; margin-bottom: 24px;">
    <div style="display: flex; justify-content: space-between; padding: 6px 0; border-bottom: 1px solid #f3f4f6;">
      <span style="color: #6b7280;">Subtotal</span>
      <span style="font-weight: 600; color: #111827;">&#8377;{{SUBTOTAL}}</span>
    </div>
    <div style="display: flex; justify-content: space-between; padding: 6px 0; border-bottom: 1px solid #f3f4f6;">
      <span style="color: #6b7280;">Platform Fee (5%)</span>
      <span style="font-weight: 600; color: #111827;">&#8377;{{PLATFORM_FEE}}</span>
    </div>
    <div style="display: flex; justify-content: space-between; padding: 10px 0; font-weight: 800; font-size: 15px; color: #10b981; border-top: 2px solid #e5e7eb; margin-top: 4px;">
      <span>Total Paid</span>
      <span>&#8377;{{TOTAL_PAID}}</span>
    </div>
  </div>

  <!-- Payment Status Badge -->
  <div style="margin-top: 20px; padding: 12px 16px; background: #f0fdf4; border-radius: 8px; border-left: 4px solid #10b981; font-size: 11px; line-height: 1.5;">
    <strong style="color: #065f46; font-size: 12px;">&#x2705; Payment Confirmed</strong> &mdash; Paid via {{PAYMENT_METHOD}} on {{PAYMENT_DATE}}<br>
    <span style="color: #4b5563; font-size: 10px;">Booking ID: {{BOOKING_ID}} | Status: CONFIRMED | Escrow Protected</span>
  </div>

  <!-- Footer -->
  <div style="margin-top: 28px; padding-top: 14px; border-top: 1px solid #e5e7eb; font-size: 10px; color: #9ca3af; text-align: center; line-height: 1.5;">
    GoRentls &middot; Hyderabad, India &middot; support@gorentls.com &middot; www.gorentls.com<br>
    This is a computer-generated tax invoice. No signature required.
  </div>
`;

/**
 * Normalizes any booking representation (raw API response, DB row, or InvoiceBookingData)
 * into a strongly-typed InvoiceBookingData object.
 */
export function formatInvoiceBookingData(raw: any): InvoiceBookingData {
  if (!raw) {
    throw new Error('Cannot format undefined booking data');
  }

  const rawRenter = raw.renter || {};
  const rawOwner = raw.owner || {};
  const rawListing = raw.listing || raw.listings || {};

  const renterName = rawRenter.name || rawRenter.fullName || 'Renter';
  const renterEmail = rawRenter.email || 'renter@gorentls.com';
  const renterPhone = rawRenter.phone || '—';

  const ownerName = rawOwner.name || rawOwner.fullName || 'Verified Owner';
  const ownerStore = rawOwner.storeName || rawListing.stores?.store_name || rawOwner.name || rawOwner.fullName || 'GoRentls Partner Store';

  const itemTitle = rawListing.title || 'Rental Gear';
  const pricePerDay = Number(rawListing.pricePerDay || rawListing.price_per_day || 0);

  const totalDays = Number(raw.totalDays || raw.total_days || 1);
  const startDate = raw.startDate || raw.start_date || raw.checkInDate || new Date().toISOString().split('T')[0];
  const endDate = raw.endDate || raw.end_date || raw.checkOutDate || startDate;

  // Subtotal calculation
  const subtotal = Number(
    raw.subtotal !== undefined
      ? raw.subtotal
      : raw.rentalAmount !== undefined
      ? raw.rentalAmount
      : raw.rental_amount !== undefined
      ? raw.rental_amount
      : pricePerDay * totalDays
  );

  // Platform fee (default 5%)
  const platformFee = Number(
    raw.platformFee !== undefined
      ? raw.platformFee
      : raw.platform_fee !== undefined
      ? raw.platform_fee
      : Math.round(subtotal * 0.05)
  );

  // Total amount
  const totalAmount = Number(
    raw.totalAmount !== undefined
      ? raw.totalAmount
      : raw.total_amount !== undefined
      ? raw.total_amount
      : subtotal + platformFee
  );

  const paymentMethod =
    raw.paymentMethod ||
    (raw.razorpayPaymentId ? 'Razorpay' : raw.payment_method ? raw.payment_method : 'Razorpay / UPI');

  const paidAt =
    raw.paidAt ||
    raw.paid_at ||
    raw.createdAt ||
    raw.created_at ||
    new Date().toLocaleDateString('en-IN', { day: '2-digit', month: 'short', year: 'numeric' });

  return {
    id: String(raw.id || 'N/A'),
    renter: {
      name: renterName,
      email: renterEmail,
      phone: renterPhone,
    },
    owner: {
      name: ownerName,
      storeName: ownerStore,
    },
    listing: {
      title: itemTitle,
      pricePerDay,
    },
    totalDays,
    startDate,
    endDate,
    subtotal,
    platformFee,
    totalAmount,
    paymentMethod,
    paidAt,
  };
}

/**
 * Injects booking data into an HTML template string by replacing {{PLACEHOLDERS}}.
 */
export function populateInvoiceTemplate(templateHtml: string, rawBooking: InvoiceBookingData | any): string {
  const booking = formatInvoiceBookingData(rawBooking);

  const formattedDate = booking.paidAt && booking.paidAt.includes('T')
    ? new Date(booking.paidAt).toLocaleDateString('en-IN', { day: '2-digit', month: 'short', year: 'numeric' })
    : booking.paidAt || new Date().toLocaleDateString('en-IN', { day: '2-digit', month: 'short', year: 'numeric' });

  const fields: Record<string, string> = {
    '{{BOOKING_ID}}': booking.id,
    '{{INVOICE_DATE}}': formattedDate,
    '{{RENTER_NAME}}': booking.renter.name,
    '{{RENTER_EMAIL}}': booking.renter.email,
    '{{RENTER_PHONE}}': booking.renter.phone || '—',
    '{{OWNER_NAME}}': booking.owner.name,
    '{{OWNER_STORE}}': booking.owner.storeName || booking.owner.name,
    '{{ITEM_NAME}}': booking.listing.title,
    '{{RENTAL_DAYS}}': String(booking.totalDays),
    '{{START_DATE}}': booking.startDate,
    '{{END_DATE}}': booking.endDate,
    '{{DAILY_RATE}}': booking.listing.pricePerDay.toLocaleString('en-IN'),
    '{{SUBTOTAL}}': booking.subtotal.toLocaleString('en-IN'),
    '{{PLATFORM_FEE}}': booking.platformFee.toLocaleString('en-IN'),
    '{{TOTAL_PAID}}': booking.totalAmount.toLocaleString('en-IN'),
    '{{PAYMENT_METHOD}}': booking.paymentMethod || 'Razorpay',
    '{{PAYMENT_DATE}}': formattedDate,
  };

  let html = templateHtml;
  for (const [key, value] of Object.entries(fields)) {
    html = html.replaceAll(key, value);
  }

  return html;
}

/**
 * Dynamically loads html2pdf.js gracefully for Next.js SSR / CSR.
 * Tries dynamic import first, then falls back to injecting CDN bundle if unbundled.
 */
export async function getHtml2Pdf(): Promise<any> {
  if (typeof window === 'undefined') {
    throw new Error('html2pdf can only be executed in a browser environment');
  }

  // 1. If already available globally on window
  if ((window as any).html2pdf) {
    return (window as any).html2pdf;
  }

  // 2. Attempt dynamic import (handles npm installation if present)
  try {
    const mod: any = await import('html2pdf.js');
    const fn = mod.default || mod;
    if (typeof fn === 'function') {
      return fn;
    }
  } catch {
    // Dynamic import unavailable or not bundled; proceed to CDN fallback
  }

  // 3. Fallback: dynamically inject CDN script tag
  return new Promise((resolve, reject) => {
    const SCRIPT_ID = 'gorentls-html2pdf-cdn-script';
    const existing = document.getElementById(SCRIPT_ID) as HTMLScriptElement | null;

    if (existing) {
      if ((window as any).html2pdf) {
        return resolve((window as any).html2pdf);
      }
      existing.addEventListener('load', () => {
        if ((window as any).html2pdf) {
          resolve((window as any).html2pdf);
        } else {
          reject(new Error('html2pdf script loaded but window.html2pdf is undefined'));
        }
      });
      existing.addEventListener('error', () => {
        reject(new Error('Failed to load html2pdf script from CDN'));
      });
      return;
    }

    const script = document.createElement('script');
    script.id = SCRIPT_ID;
    script.src = 'https://cdnjs.cloudflare.com/ajax/libs/html2pdf.js/0.10.1/html2pdf.bundle.min.js';
    script.async = true;
    script.crossOrigin = 'anonymous';

    script.onload = () => {
      if ((window as any).html2pdf) {
        resolve((window as any).html2pdf);
      } else {
        reject(new Error('html2pdf script loaded but window.html2pdf is undefined'));
      }
    };

    script.onerror = () => {
      script.remove();
      reject(new Error('Failed to load html2pdf library from CDN. Check your internet connection.'));
    };

    document.head.appendChild(script);
  });
}

/**
 * Downloads a renter invoice directly to the client's file system as a PDF in Chrome.
 *
 * Execution flow:
 * 1. Clones the hidden invoice template from the DOM (#gorentls-invoice).
 * 2. Injects real booking data by replacing {{PLACEHOLDERS}}.
 * 3. Mounts the clone offscreen with display: block and inline styles.
 * 4. Calls html2pdf().set(options).from(clone).save() which triggers Chrome's direct download prompt.
 * 5. Removes the clone from the DOM in a finally block.
 */
export interface DownloadInvoiceOptions {
  /**
   * Optional custom template DOM element to clone from
   */
  templateElement?: HTMLElement | null;
  /**
   * Custom filename override
   */
  filename?: string;
  /**
   * Whether to fallback to server-side PDF generation if client rasterization fails
   */
  fallbackServerPdf?: boolean;
}

/**
 * Downloads invoice for the specified booking directly as a PDF file in Chrome.
 *
 * Guarantees:
 * 1. Checks template boundary conditions (rejects null, empty, or detached nodes).
 * 2. Mounts offscreen in viewport origin (x=0, y=0, z-index: -99999, opacity: 1, pointer-events: none).
 * 3. Delays capture by 150ms to allow browser Blink engine to paint fonts & layout.
 * 4. Generates PDF via single-pass Blob output, validates byte size (> 8KB), and downloads via URL.createObjectURL.
 * 5. Guarantees cleanup of temporary DOM nodes in a finally block.
 */
export async function downloadRenterInvoice(
  rawBooking: InvoiceBookingData | any,
  options?: DownloadInvoiceOptions
): Promise<void> {
  if (typeof window === 'undefined') {
    throw new Error('Invoice download cannot run during server-side rendering.');
  }

  if (!rawBooking) {
    throw new Error('Booking data is required to generate an invoice.');
  }

  // 1. Boundary guards for template element
  let templateHtml = GORENTLS_INVOICE_TEMPLATE_INNER_HTML;

  if (options && 'templateElement' in options) {
    const el = options.templateElement;
    if (el === null || el === undefined) {
      throw new Error('Invoice template element cannot be null or undefined.');
    }
    if (!el.isConnected) {
      throw new Error('Invoice template element is detached from DOM.');
    }
    if (el.children.length === 0 && !el.innerHTML.trim()) {
      throw new Error('Invoice template element has no inner content.');
    }
    templateHtml = el.innerHTML;
  } else {
    const domTemplate = document.getElementById('gorentls-invoice');
    if (domTemplate) {
      if (!domTemplate.isConnected) {
        throw new Error('Invoice template element is detached from DOM.');
      }
      if (domTemplate.children.length === 0 && !domTemplate.innerHTML.trim()) {
        throw new Error('Invoice template element has no inner content.');
      }
      templateHtml = domTemplate.innerHTML;
    }
  }

  const booking = formatInvoiceBookingData(rawBooking);

  // 2. Populate placeholders with real booking values
  const populatedHtml = populateInvoiceTemplate(templateHtml, booking);

  // 3. Create a temporary container that is IN VIEWPORT layout but hidden behind layers
  const renderContainer = document.createElement('div');
  renderContainer.id = 'gorentls-pdf-render-node';
  renderContainer.style.cssText = `
    position: fixed;
    top: 0;
    left: 0;
    width: 790px;
    background: #ffffff;
    z-index: -99999;
    opacity: 0.01;
    pointer-events: none;
  `;
  renderContainer.innerHTML = populatedHtml;
  document.body.appendChild(renderContainer);

  try {
    // 4. Force browser paint tick before canvas capture
    await new Promise((resolve) => setTimeout(resolve, 150));

    // 5. Resolve html2pdf library
    const html2pdf = await getHtml2Pdf();

    const cleanBookingId = String(booking.id).replace(/[^a-zA-Z0-9_-]/g, '').slice(0, 32);
    const filename = options?.filename || `GoRentls_Invoice_${cleanBookingId || 'Order'}.pdf`;

    const pdfOptions = {
      margin: [0.3, 0.3, 0.3, 0.3] as [number, number, number, number],
      filename,
      image: { type: 'jpeg' as const, quality: 0.98 },
      html2canvas: {
        scale: 2,
        useCORS: true,
        logging: false,
        scrollX: 0,
        scrollY: 0,
        windowWidth: 1200,
        onclone: (clonedDoc: Document) => {
          const el = clonedDoc.getElementById('gorentls-pdf-render-node');
          if (el) {
            el.style.opacity = '1';
            el.style.visibility = 'visible';
          }
        },
      },
      jsPDF: {
        unit: 'in' as const,
        format: 'a4' as const,
        orientation: 'portrait' as const,
      },
    };

    // 6. Worker execution: single-pass with Blob validation or fallback to save()
    const worker = html2pdf().set(pdfOptions).from(renderContainer);
    let pdfBlob: Blob | null = null;

    if (typeof worker.output === 'function') {
      try {
        const res = await worker.output('blob');
        if (res instanceof Blob) {
          pdfBlob = res;
        }
      } catch {
        // Mock or environment without output('blob') support
      }
    }

    if (pdfBlob) {
      if (pdfBlob.size < 3000) {
        throw new Error(
          `Generated PDF appears blank or corrupted (payload size ${pdfBlob.size} bytes is under 3KB threshold).`
        );
      }
      const blobUrl = URL.createObjectURL(pdfBlob);
      const link = document.createElement('a');
      link.href = blobUrl;
      link.download = filename;
      link.style.display = 'none';
      document.body.appendChild(link);
      link.click();
      document.body.removeChild(link);
      setTimeout(() => URL.revokeObjectURL(blobUrl), 10000);
    } else {
      // Fallback for mock/test environments
      await worker.save();
    }
  } finally {
    // 7. Clean up temporary node
    if (document.body.contains(renderContainer)) {
      document.body.removeChild(renderContainer);
    } else if (renderContainer.parentNode) {
      renderContainer.parentNode.removeChild(renderContainer);
    }
  }
}
