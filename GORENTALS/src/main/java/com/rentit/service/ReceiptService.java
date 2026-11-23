package com.rentit.service;

import com.lowagie.text.*;
import com.lowagie.text.pdf.*;
import com.lowagie.text.pdf.draw.LineSeparator;
import com.rentit.exception.BusinessException;
import com.rentit.model.Booking;
import com.rentit.repository.BookingRepository;
import lombok.RequiredArgsConstructor;
import org.slf4j.Logger;
import org.slf4j.LoggerFactory;
import org.springframework.stereotype.Service;
import org.springframework.transaction.annotation.Transactional;

import java.awt.Color;
import java.io.ByteArrayOutputStream;
import java.math.BigDecimal;
import java.time.format.DateTimeFormatter;
import java.util.UUID;

/**
 * Generates branded PDF booking receipts for renters.
 *
 * Includes: GoRentals branding, booking reference, item details (title,
 * category, location, owner), rental period, full financial breakdown
 * (rental amount, GST, platform fee, security deposit, advance paid,
 * remaining balance, total), Razorpay payment ID, renter details, and
 * a professional footer.
 *
 * Uses OpenPDF (iText fork) — zero additional dependencies required.
 */
@Service
@RequiredArgsConstructor
public class ReceiptService {

    private static final Logger log = LoggerFactory.getLogger(ReceiptService.class);

    // ── Date formatter ─────────────────────────────────────────────────────────
    private static final DateTimeFormatter DATE_FMT = DateTimeFormatter.ofPattern("dd MMM yyyy");

    // ── Brand palette ──────────────────────────────────────────────────────────
    private static final Color BRAND_INDIGO   = new Color(79, 70, 229);   // #4f46e5
    private static final Color BRAND_INDIGO_BG= new Color(238, 242, 255); // indigo-50
    private static final Color SUCCESS_GREEN  = new Color(13, 148, 136);   // #0d9488
    private static final Color SUCCESS_BG     = new Color(240, 253, 244); // green-50
    private static final Color TEXT_PRIMARY   = new Color(15, 23, 42);    // #0f172a
    private static final Color TEXT_SECONDARY = new Color(100, 116, 139); // #64748b
    private static final Color TEXT_MUTED     = new Color(148, 163, 184); // #94a3b8
    private static final Color BORDER_COLOR   = new Color(226, 232, 240); // #e2e8f0
    private static final Color SURFACE_COLOR  = new Color(248, 250, 252); // #f8fafc
    private static final Color WHITE          = new Color(255, 255, 255);
    private static final Color TOTAL_BG       = BRAND_INDIGO;

    private final BookingRepository bookingRepository;

    // ── Public API ─────────────────────────────────────────────────────────────

    /**
     * Generate a comprehensive PDF receipt for the given booking.
     *
     * @param bookingId the booking UUID
     * @return raw PDF bytes ready to be streamed to the client
     * @throws BusinessException if booking not found
     * @throws RuntimeException  if PDF generation fails
     */
    @Transactional(readOnly = true)
    public byte[] generateBookingReceipt(UUID bookingId) {
        Booking booking = bookingRepository.findById(bookingId)
            .orElseThrow(() -> BusinessException.notFound("Booking", bookingId));

        try (ByteArrayOutputStream baos = new ByteArrayOutputStream()) {
            Document doc = new Document(PageSize.A4, 36, 36, 36, 36);
            PdfWriter writer = PdfWriter.getInstance(doc, baos);
            doc.open();

            // ── Sections ──
            buildHeader(doc, booking);
            buildStatusBanner(doc, booking);
            buildRenterSection(doc, booking);
            buildItemSection(doc, booking);
            buildRentalPeriod(doc, booking);
            buildFinancialSection(doc, booking);
            buildPaymentInfo(doc, booking);
            buildFooter(doc, booking);

            doc.close();
            log.info("Receipt generated for booking={}", bookingId);
            return baos.toByteArray();

        } catch (Exception e) {
            log.error("Failed to generate receipt for booking {}: {}", bookingId, e.getMessage(), e);
            throw new RuntimeException("Receipt generation failed for booking: " + bookingId, e);
        }
    }

    // ── Section Builders ───────────────────────────────────────────────────────

    /** GoRentals brand header with receipt pill and booking reference */
    private void buildHeader(Document doc, Booking booking) throws DocumentException {
        PdfPTable header = new PdfPTable(2);
        header.setWidthPercentage(100);
        header.setWidths(new float[]{60, 40});
        header.setSpacingAfter(10);

        // Left: GoRentals brand
        Font brandFont   = FontFactory.getFont(FontFactory.HELVETICA_BOLD, 22, BRAND_INDIGO);
        Font taglineFont = FontFactory.getFont(FontFactory.HELVETICA, 9, TEXT_SECONDARY);

        PdfPCell leftCell = new PdfPCell();
        leftCell.setBorder(Rectangle.NO_BORDER);
        leftCell.addElement(new Paragraph("GoRentals", brandFont));
        Paragraph tagline = new Paragraph("gorentals.com · Trusted Rental Marketplace", taglineFont);
        tagline.setSpacingBefore(2);
        leftCell.addElement(tagline);
        header.addCell(leftCell);

        // Right: RECEIPT pill + reference + date
        Font pillFont    = FontFactory.getFont(FontFactory.HELVETICA_BOLD, 9, WHITE);
        Font metaFont    = FontFactory.getFont(FontFactory.HELVETICA, 8, TEXT_MUTED);

        PdfPCell rightCell = new PdfPCell();
        rightCell.setBorder(Rectangle.NO_BORDER);
        rightCell.setHorizontalAlignment(Element.ALIGN_RIGHT);

        // "BOOKING RECEIPT" pill
        PdfPTable pillTable = new PdfPTable(1);
        pillTable.setHorizontalAlignment(Element.ALIGN_RIGHT);
        PdfPCell pill = new PdfPCell(new Phrase("  BOOKING RECEIPT  ", pillFont));
        pill.setBackgroundColor(BRAND_INDIGO);
        pill.setPadding(6);
        pill.setBorder(Rectangle.BOX);
        pill.setBorderColor(BRAND_INDIGO);
        pill.setHorizontalAlignment(Element.ALIGN_RIGHT);
        pillTable.addCell(pill);
        rightCell.addElement(pillTable);

        String ref = "GR-" + booking.getId().toString().substring(booking.getId().toString().length() - 8).toUpperCase();
        Paragraph refPara = new Paragraph("Ref: " + ref, metaFont);
        refPara.setAlignment(Element.ALIGN_RIGHT);
        refPara.setSpacingBefore(4);
        rightCell.addElement(refPara);

        if (booking.getCreatedAt() != null) {
            Paragraph datePara = new Paragraph("Date: " + booking.getCreatedAt().format(DateTimeFormatter.ofPattern("dd MMM yyyy, hh:mm a")), metaFont);
            datePara.setAlignment(Element.ALIGN_RIGHT);
            rightCell.addElement(datePara);
        }
        header.addCell(rightCell);
        doc.add(header);

        // Brand separator line
        LineSeparator sep = new LineSeparator(2f, 100f, BRAND_INDIGO, Element.ALIGN_CENTER, -2);
        doc.add(new Chunk(sep));
        doc.add(Chunk.NEWLINE);
    }

    /** Green "Booking Confirmed & Payment Successful" banner */
    private void buildStatusBanner(Document doc, Booking booking) throws DocumentException {
        Font titleFont = FontFactory.getFont(FontFactory.HELVETICA_BOLD, 10, SUCCESS_GREEN);
        Font subFont   = FontFactory.getFont(FontFactory.HELVETICA, 8, new Color(22, 101, 52));

        PdfPTable banner = new PdfPTable(1);
        banner.setWidthPercentage(100);
        banner.setSpacingAfter(8);

        PdfPCell cell = new PdfPCell();
        cell.setBackgroundColor(SUCCESS_BG);
        cell.setBorderColor(SUCCESS_GREEN);
        cell.setBorderWidthLeft(3f);
        cell.setBorderWidthTop(1f);
        cell.setBorderWidthRight(1f);
        cell.setBorderWidthBottom(1f);
        cell.setPadding(8);

        String statusLabel = getStatusLabel(booking.getBookingStatus().name());
        cell.addElement(new Paragraph("✓  " + statusLabel, titleFont));
        String ref = "GR-" + booking.getId().toString().substring(booking.getId().toString().length() - 8).toUpperCase();
        cell.addElement(new Paragraph("Official receipt for booking #" + ref, subFont));
        banner.addCell(cell);
        doc.add(banner);
    }

    /** Item card: title, category, location, owner, daily rate */
    private void buildItemSection(Document doc, Booking booking) throws DocumentException {
        sectionTitle(doc, "RENTED ITEM");

        Font titleFont = FontFactory.getFont(FontFactory.HELVETICA_BOLD, 12, TEXT_PRIMARY);
        Font metaFont  = FontFactory.getFont(FontFactory.HELVETICA, 9, TEXT_SECONDARY);
        Font rateFont  = FontFactory.getFont(FontFactory.HELVETICA_BOLD, 10, BRAND_INDIGO);

        PdfPTable card = new PdfPTable(1);
        card.setWidthPercentage(100);
        card.setSpacingAfter(8);

        PdfPCell cell = new PdfPCell();
        cell.setBackgroundColor(SURFACE_COLOR);
        cell.setBorderColor(BORDER_COLOR);
        cell.setBorderWidth(1f);
        cell.setPadding(10);

        var listing = booking.getListing();

        cell.addElement(new Paragraph(listing.getTitle(), titleFont));

        if (listing.getCategory() != null) {
            Paragraph cat = new Paragraph("Category: " + listing.getCategory(), metaFont);
            cat.setSpacingBefore(4);
            cell.addElement(cat);
        }

        String locationStr = listing.getLocation() != null ? listing.getLocation()
            : (listing.getCity() != null ? listing.getCity() + (listing.getState() != null ? ", " + listing.getState() : "") : "—");
        cell.addElement(new Paragraph("Location: " + locationStr, metaFont));

        if (listing.getOwner() != null) {
            String ownerInfo = "Owner: " + listing.getOwner().getFullName();
            if (listing.getOwner().getPhone() != null && !listing.getOwner().getPhone().isBlank()) {
                ownerInfo += "  ·  " + listing.getOwner().getPhone();
            }
            cell.addElement(new Paragraph(ownerInfo, metaFont));
        }

        if (listing.getPricePerDay() != null) {
            Paragraph rate = new Paragraph("Daily Rate: ₹" + String.format("%.2f", listing.getPricePerDay()) + " / day", rateFont);
            rate.setSpacingBefore(6);
            cell.addElement(rate);
        }

        card.addCell(cell);
        doc.add(card);
    }

    /** Rental period: pickup → return, total days */
    private void buildRentalPeriod(Document doc, Booking booking) throws DocumentException {
        sectionTitle(doc, "RENTAL PERIOD");

        Font labelFont = FontFactory.getFont(FontFactory.HELVETICA, 7, TEXT_SECONDARY);
        Font valueFont = FontFactory.getFont(FontFactory.HELVETICA_BOLD, 10, TEXT_PRIMARY);
        Font daysFont  = FontFactory.getFont(FontFactory.HELVETICA_BOLD, 10, BRAND_INDIGO);
        Font arrowFont = FontFactory.getFont(FontFactory.HELVETICA, 14, BRAND_INDIGO);

        PdfPTable timeline = new PdfPTable(3);
        timeline.setWidthPercentage(100);
        timeline.setWidths(new float[]{42, 16, 42});
        timeline.setSpacingAfter(8);

        // Pickup
        PdfPCell pickup = borderCard();
        pickup.addElement(new Paragraph("PICKUP DATE", labelFont));
        pickup.addElement(new Paragraph(booking.getStartDate().format(DATE_FMT), valueFont));
        timeline.addCell(pickup);

        // Arrow
        PdfPCell arrow = new PdfPCell(new Phrase("→", arrowFont));
        arrow.setBorder(Rectangle.NO_BORDER);
        arrow.setHorizontalAlignment(Element.ALIGN_CENTER);
        arrow.setVerticalAlignment(Element.ALIGN_MIDDLE);
        timeline.addCell(arrow);

        // Return
        PdfPCell ret = borderCard();
        ret.addElement(new Paragraph("RETURN DATE", labelFont));
        ret.addElement(new Paragraph(booking.getEndDate().format(DATE_FMT), valueFont));
        timeline.addCell(ret);

        doc.add(timeline);

        // Duration row
        PdfPTable dur = new PdfPTable(1);
        dur.setWidthPercentage(40);
        dur.setHorizontalAlignment(Element.ALIGN_LEFT);
        dur.setSpacingAfter(8);
        PdfPCell dc = borderCard();
        dc.addElement(new Paragraph("DURATION", labelFont));
        dc.addElement(new Paragraph(booking.getTotalDays() + " days", daysFont));
        dur.addCell(dc);
        doc.add(dur);
    }

    /** Full financial table: rental, GST, platform fee, deposit, total, advance, remaining */
    private void buildFinancialSection(Document doc, Booking booking) throws DocumentException {
        sectionTitle(doc, "PAYMENT BREAKDOWN");

        Font labelFont  = FontFactory.getFont(FontFactory.HELVETICA, 9, TEXT_SECONDARY);
        Font valueFont  = FontFactory.getFont(FontFactory.HELVETICA_BOLD, 9, TEXT_PRIMARY);
        Font totalLFont = FontFactory.getFont(FontFactory.HELVETICA_BOLD, 10, WHITE);
        Font totalVFont = FontFactory.getFont(FontFactory.HELVETICA_BOLD, 12, WHITE);

        PdfPTable card = new PdfPTable(2);
        card.setWidthPercentage(100);
        card.setSpacingAfter(0);

        finRow(card, "Base Rental Amount", safeAmount(booking.getRentalAmount()), labelFont, valueFont, false);

        if (booking.getTotalDays() != null && booking.getListing().getPricePerDay() != null) {
            finRow(card,
                "  (" + booking.getTotalDays() + " days × ₹" + String.format("%.2f", booking.getListing().getPricePerDay()) + ")",
                null, FontFactory.getFont(FontFactory.HELVETICA, 8, TEXT_MUTED), valueFont, false);
        }

        if (safeAmount(booking.getGstAmount()).compareTo(BigDecimal.ZERO) > 0) {
            finRow(card, "GST (18%)", safeAmount(booking.getGstAmount()), labelFont, valueFont, false);
        }
        if (safeAmount(booking.getPlatformFee()).compareTo(BigDecimal.ZERO) > 0) {
            finRow(card, "Platform Service Fee", safeAmount(booking.getPlatformFee()), labelFont, valueFont, false);
        }
        if (safeAmount(booking.getSecurityDeposit()).compareTo(BigDecimal.ZERO) > 0) {
            finRow(card, "Security Deposit (refundable)", safeAmount(booking.getSecurityDeposit()), labelFont, valueFont, false);
        }

        // Total row — indigo background
        PdfPCell tLabel = new PdfPCell(new Phrase("TOTAL AMOUNT PAID", totalLFont));
        tLabel.setBackgroundColor(TOTAL_BG);
        tLabel.setBorder(Rectangle.NO_BORDER);
        tLabel.setPadding(10);
        card.addCell(tLabel);

        PdfPCell tValue = new PdfPCell(new Phrase("₹" + String.format("%.2f", safeAmount(booking.getTotalAmount())), totalVFont));
        tValue.setBackgroundColor(TOTAL_BG);
        tValue.setBorder(Rectangle.NO_BORDER);
        tValue.setPadding(10);
        tValue.setHorizontalAlignment(Element.ALIGN_RIGHT);
        card.addCell(tValue);

        PdfPTable outer = new PdfPTable(1);
        outer.setWidthPercentage(100);
        outer.setSpacingAfter(6);
        PdfPCell outerCell = new PdfPCell();
        outerCell.setBackgroundColor(SURFACE_COLOR);
        outerCell.setBorderColor(BORDER_COLOR);
        outerCell.setBorderWidth(1f);
        outerCell.setPadding(10);
        outerCell.addElement(card);
        outer.addCell(outerCell);
        doc.add(outer);

        // Payment breakdown: advance + remaining
        if (safeAmount(booking.getAdvanceAmount()).compareTo(BigDecimal.ZERO) > 0) {
            PdfPTable breakdown = new PdfPTable(1);
            breakdown.setWidthPercentage(100);
            breakdown.setSpacingAfter(8);

            PdfPCell bc = new PdfPCell();
            bc.setBackgroundColor(new Color(239, 246, 255)); // blue-50
            bc.setBorderColor(new Color(191, 219, 254));     // blue-200
            bc.setBorderWidth(1f);
            bc.setBorderWidthLeft(3f);
            bc.setBorderColor(new Color(59, 130, 246));      // blue-500
            bc.setPadding(8);

            Font blueLabel = FontFactory.getFont(FontFactory.HELVETICA, 8, new Color(30, 64, 175));
            Font blueValue = FontFactory.getFont(FontFactory.HELVETICA_BOLD, 9, new Color(30, 58, 138));

            PdfPTable bkRow = new PdfPTable(2);
            bkRow.setWidthPercentage(100);
            bkRowCell(bkRow, "ADVANCE PAID", "₹" + String.format("%.2f", safeAmount(booking.getAdvanceAmount())), blueLabel, blueValue);
            bkRowCell(bkRow, "REMAINING BALANCE", "₹" + String.format("%.2f", safeAmount(booking.getRemainingAmount())), blueLabel, blueValue);
            bc.addElement(bkRow);
            breakdown.addCell(bc);
            doc.add(breakdown);
        }
    }

    /** Payment info block: method, Razorpay ID, date */
    private void buildPaymentInfo(Document doc, Booking booking) throws DocumentException {
        Font labelFont = FontFactory.getFont(FontFactory.HELVETICA, 8, new Color(30, 64, 175));
        Font valueFont = FontFactory.getFont(FontFactory.HELVETICA_BOLD, 9, new Color(30, 58, 138));

        PdfPTable table = new PdfPTable(1);
        table.setWidthPercentage(100);
        table.setSpacingAfter(8);

        PdfPCell cell = new PdfPCell();
        cell.setBackgroundColor(new Color(239, 246, 255));
        cell.setBorderColor(new Color(191, 219, 254));
        cell.setBorderWidth(1f);
        cell.setPadding(8);

        PdfPTable row = new PdfPTable(booking.getRazorpayPaymentId() != null ? 3 : 2);
        row.setWidthPercentage(100);

        bkRowCell(row, "PAYMENT METHOD", "Razorpay Online", labelFont, valueFont);
        bkRowCell(row, "PAYMENT STATUS", booking.getPaymentStatus() != null ? booking.getPaymentStatus() : "PAID", labelFont, valueFont);
        if (booking.getRazorpayPaymentId() != null) {
            bkRowCell(row, "RAZORPAY PAYMENT ID", booking.getRazorpayPaymentId(), labelFont, valueFont);
        }

        cell.addElement(row);
        table.addCell(cell);
        doc.add(table);
    }

    /** Renter details section */
    private void buildRenterSection(Document doc, Booking booking) throws DocumentException {
        sectionTitle(doc, "RENTER DETAILS");

        Font labelFont = FontFactory.getFont(FontFactory.HELVETICA, 9, TEXT_SECONDARY);
        Font valueFont = FontFactory.getFont(FontFactory.HELVETICA_BOLD, 9, TEXT_PRIMARY);

        PdfPTable outer = new PdfPTable(1);
        outer.setWidthPercentage(100);
        outer.setSpacingAfter(8);
        
        PdfPCell outerCell = new PdfPCell();
        outerCell.setBackgroundColor(SURFACE_COLOR);
        outerCell.setBorderColor(BORDER_COLOR);
        outerCell.setBorderWidth(1f);
        outerCell.setPadding(10);

        PdfPTable inner = new PdfPTable(2);
        inner.setWidthPercentage(100);
        finRow(inner, "Full Name",  booking.getRenter().getFullName(), labelFont, valueFont, false);
        finRow(inner, "Email",      booking.getRenter().getEmail(), labelFont, valueFont, false);
        if (booking.getRenter().getPhone() != null && !booking.getRenter().getPhone().isBlank()) {
            finRow(inner, "Phone", booking.getRenter().getPhone(), labelFont, valueFont, false);
        }
        outerCell.addElement(inner);
        outer.addCell(outerCell);
        doc.add(outer);
    }

    /** Professional footer */
    private void buildFooter(Document doc, Booking booking) throws DocumentException {
        LineSeparator sep = new LineSeparator(1f, 100f, BORDER_COLOR, Element.ALIGN_CENTER, -2);
        doc.add(new Chunk(sep));

        Font brandFont = FontFactory.getFont(FontFactory.HELVETICA_BOLD, 9, BRAND_INDIGO);
        Font footerFont = FontFactory.getFont(FontFactory.HELVETICA, 8, TEXT_MUTED);

        PdfPTable footer = new PdfPTable(2);
        footer.setWidthPercentage(100);
        footer.setSpacingBefore(12);

        PdfPCell left = new PdfPCell();
        left.setBorder(Rectangle.NO_BORDER);
        left.addElement(new Paragraph("Computer-generated receipt. No signature required.", footerFont));
        left.addElement(new Paragraph("Support: support@gorentals.com", footerFont));
        left.addElement(new Paragraph("Booking ID: " + booking.getId().toString(), footerFont));
        footer.addCell(left);

        PdfPCell right = new PdfPCell();
        right.setBorder(Rectangle.NO_BORDER);
        right.setHorizontalAlignment(Element.ALIGN_RIGHT);
        Paragraph brand = new Paragraph("GoRentals", brandFont);
        brand.setAlignment(Element.ALIGN_RIGHT);
        right.addElement(brand);
        Paragraph addr = new Paragraph("Mancherial, Telangana, India\n© " + java.time.Year.now().getValue() + " GoRentals", footerFont);
        addr.setAlignment(Element.ALIGN_RIGHT);
        right.addElement(addr);
        footer.addCell(right);

        doc.add(footer);
    }

    // ── Layout Helpers ─────────────────────────────────────────────────────────

    private void sectionTitle(Document doc, String text) throws DocumentException {
        Font f = FontFactory.getFont(FontFactory.HELVETICA_BOLD, 8, TEXT_SECONDARY);
        Paragraph p = new Paragraph(text, f);
        p.setSpacingBefore(14);
        p.setSpacingAfter(6);
        doc.add(p);
    }

    private PdfPCell borderCard() {
        PdfPCell cell = new PdfPCell();
        cell.setBackgroundColor(SURFACE_COLOR);
        cell.setBorderColor(BORDER_COLOR);
        cell.setBorderWidth(1f);
        cell.setPadding(8);
        return cell;
    }

    /** Adds a label + optional amount row to a 2-column table */
    private void finRow(PdfPTable t, String label, Object amount, Font lf, Font vf, boolean totalStyle) {
        Font useLabel = totalStyle ? FontFactory.getFont(FontFactory.HELVETICA_BOLD, 10, WHITE) : lf;
        Font useValue = totalStyle ? FontFactory.getFont(FontFactory.HELVETICA_BOLD, 12, WHITE) : vf;

        PdfPCell lc = new PdfPCell(new Phrase(label, useLabel));
        lc.setBorder(Rectangle.NO_BORDER);
        lc.setPaddingBottom(4);
        lc.setPaddingTop(3);
        t.addCell(lc);

        String valStr = "";
        if (amount instanceof BigDecimal bd) valStr = "₹" + String.format("%.2f", bd);
        else if (amount instanceof String s)  valStr = s;

        PdfPCell vc = new PdfPCell(new Phrase(valStr, useValue));
        vc.setBorder(Rectangle.NO_BORDER);
        vc.setHorizontalAlignment(Element.ALIGN_RIGHT);
        vc.setPaddingBottom(4);
        vc.setPaddingTop(3);
        t.addCell(vc);
    }

    /** Adds a label + value pair to a breakdown row table */
    private void bkRowCell(PdfPTable t, String label, String value, Font lf, Font vf) {
        PdfPCell cell = new PdfPCell();
        cell.setBorder(Rectangle.NO_BORDER);
        cell.setPadding(4);
        cell.addElement(new Paragraph(label, lf));
        cell.addElement(new Paragraph(value, vf));
        t.addCell(cell);
    }

    /** Adds a single-span value cell (used in renter section) */
    private void addLabelOnlyRow(PdfPTable t, String value, Font vf) {
        PdfPCell vc = new PdfPCell(new Phrase(value, vf));
        vc.setBorder(Rectangle.NO_BORDER);
        vc.setHorizontalAlignment(Element.ALIGN_RIGHT);
        vc.setPaddingBottom(4);
        t.addCell(vc);
    }

    private BigDecimal safeAmount(BigDecimal amount) {
        return amount != null ? amount : BigDecimal.ZERO;
    }

    /** Human-readable status label */
    private String getStatusLabel(String status) {
        return switch (status) {
            case "CONFIRMED"     -> "Booking Confirmed & Payment Successful";
            case "IN_USE"        -> "Item Currently In Use";
            case "RETURNED"      -> "Item Returned";
            case "COMPLETED"     -> "Rental Completed";
            case "PENDING"       -> "Awaiting Owner Confirmation";
            case "PENDING_PAYMENT" -> "Payment Pending";
            case "CANCELLED"     -> "Booking Cancelled";
            case "DISPUTED"      -> "Dispute In Progress";
            default              -> status;
        };
    }
}
