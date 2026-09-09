package com.rentit.controller;

import com.rentit.dto.payment.*;
import com.rentit.exception.BusinessException;
import com.rentit.model.Booking;
import com.rentit.model.Payment;
import com.rentit.model.enums.EscrowStatus;
import com.rentit.model.enums.PaymentKind;
import com.rentit.repository.BookingRepository;
import com.rentit.repository.PaymentRepository;
import com.rentit.repository.UserRepository;
import com.rentit.service.BookingEscrowService;
import com.rentit.service.RazorpayIntegrationService;
import com.rentit.service.NotificationService;
import com.rentit.model.enums.BookingStatus;
import java.util.List;
import org.springframework.http.HttpStatus;
import jakarta.validation.Valid;
import org.json.JSONObject;
import org.slf4j.Logger;
import org.slf4j.LoggerFactory;

import org.springframework.http.ResponseEntity;
import org.springframework.security.access.prepost.PreAuthorize;
import org.springframework.security.core.annotation.AuthenticationPrincipal;
import org.springframework.security.core.userdetails.UserDetails;
import org.springframework.web.bind.annotation.*;

import java.math.BigDecimal;
import java.time.Instant;
import java.util.Map;
import java.util.UUID;

import io.micrometer.core.instrument.Counter;
import io.micrometer.core.instrument.MeterRegistry;
import io.micrometer.core.instrument.Timer;

import io.swagger.v3.oas.annotations.Operation;

import io.swagger.v3.oas.annotations.media.Content;
import io.swagger.v3.oas.annotations.media.Schema;
import io.swagger.v3.oas.annotations.responses.ApiResponse;
import io.swagger.v3.oas.annotations.responses.ApiResponses;
import io.swagger.v3.oas.annotations.tags.Tag;

/**
 * Payment and escrow management endpoints.
 *
 * BASE URL: /api/payments
 *
 * Endpoint summary:
 *   POST   /api/payments/order              Create Razorpay order (advance or final)
 *   POST   /api/payments/confirm            Verify signature + apply captured payment
 *   GET    /api/payments/escrow/{bookingId} Escrow summary for a booking
 *   POST   /api/payments/refund             Admin: issue refund (non-dispute)
 *
 * Security model:
 *   - RENTER: createOrder, confirmPayment, getEscrowSummary (own bookings only)
 *   - OWNER:  getEscrowSummary (own listings' bookings only)
 *   - ADMIN:  refund + all of the above
 *
 * Notes:
 *   - Signature verification happens HERE before any service call. If the
 *     signature is invalid, we return 400 immediately without touching escrow.
 *   - All domain state changes are in BookingEscrowService — controller is thin.
 *   - PrincipalId is resolved from the JWT subject claim (UUID string).
 */
@RestController
@RequestMapping("/api/payments")
@Tag(name = "Payments & Escrow", description = "Razorpay PG + escrow lifecycle")
public class BookingPaymentController {

    private static final Logger log = LoggerFactory.getLogger(BookingPaymentController.class);
    private static final com.fasterxml.jackson.databind.ObjectMapper MAPPER =
            new com.fasterxml.jackson.databind.ObjectMapper();

    private final RazorpayIntegrationService razorpay;
    private final BookingEscrowService       escrowService;
    private final BookingRepository          bookingRepo;
    private final PaymentRepository          paymentRepo;
    private final UserRepository            userRepo;
    private final NotificationService       notificationService;
    private final com.rentit.repository.BookingIntentRepository bookingIntentRepo;
    private final com.rentit.repository.ListingRepository       listingRepo;
    private final Counter orderCreatedCounter;
    private final Counter paymentConfirmedCounter;
    private final Counter paymentFailedCounter;
    private final Timer razorpayApiTimer;

    @org.springframework.beans.factory.annotation.Value("${app.enable-deposit-collection:false}")
    private boolean enableDepositCollection;

    @org.springframework.context.annotation.Lazy
    @org.springframework.beans.factory.annotation.Autowired
    private BookingPaymentController self;

    public BookingPaymentController(
        RazorpayIntegrationService razorpay,
        BookingEscrowService       escrowService,
        BookingRepository          bookingRepo,
        PaymentRepository          paymentRepo,
        UserRepository            userRepo,
        NotificationService       notificationService,
        com.rentit.repository.BookingIntentRepository bookingIntentRepo,
        com.rentit.repository.ListingRepository       listingRepo,
        MeterRegistry              meterRegistry
    ) {
        this.razorpay      = razorpay;
        this.escrowService = escrowService;
        this.bookingRepo   = bookingRepo;
        this.paymentRepo   = paymentRepo;
        this.userRepo      = userRepo;
        this.notificationService = notificationService;
        this.bookingIntentRepo = bookingIntentRepo;
        this.listingRepo       = listingRepo;

        this.orderCreatedCounter = Counter.builder("payments.orders.created")
            .description("Total Razorpay orders created")
            .register(meterRegistry);
        this.paymentConfirmedCounter = Counter.builder("payments.confirmed")
            .description("Total payments applied to escrow")
            .register(meterRegistry);
        this.paymentFailedCounter = Counter.builder("payments.failed")
            .description("Total failed payment confirmations")
            .register(meterRegistry);
        this.razorpayApiTimer = Timer.builder("payments.razorpay.api.latency")
            .description("Razorpay API call latency")
            .register(meterRegistry);
    }

    // ── POST /api/payments/order ──────────────────────────────────────────────

    /**
     * Create a Razorpay order for the next due payment on a booking.
     *
     * The response JSON is passed DIRECTLY to the Razorpay Checkout JS SDK
     * on the frontend — no transformation needed.
     *
     * Payment kind resolution:
     *   - ADVANCE           → booking.advanceAmount
     *   - FINAL             → booking.remainingAmount
     *   - SECURITY_DEPOSIT  → booking.securityDeposit (if applicable)
     *
     * @param principal  authenticated user (resolved from JWT)
     */
    @Operation(
        summary     = "Get pricing quote",
        description = "Returns the authoritative price quote from the backend and persists it as a draft booking intent."
    )
    @GetMapping("/quote")
    @PreAuthorize("isAuthenticated()")
    public ResponseEntity<Map<String, Object>> getQuote(
        @RequestParam UUID listingId,
        @RequestParam @org.springframework.format.annotation.DateTimeFormat(iso = org.springframework.format.annotation.DateTimeFormat.ISO.DATE) java.time.LocalDate startDate,
        @RequestParam @org.springframework.format.annotation.DateTimeFormat(iso = org.springframework.format.annotation.DateTimeFormat.ISO.DATE) java.time.LocalDate endDate,
        @RequestParam(required = false) BigDecimal advancePct,
        @RequestParam(required = false) String rentalMode,
        @AuthenticationPrincipal UserDetails principal
    ) {
        UUID userId = resolveUserId(principal);
        long days = java.time.temporal.ChronoUnit.DAYS.between(startDate, endDate);
        if (days < 1) {
            throw new BusinessException("End date must be after start date", "INVALID_DATE_RANGE", HttpStatus.BAD_REQUEST);
        }

        com.rentit.model.Listing listing = listingRepo.findById(listingId)
            .orElseThrow(() -> BusinessException.notFound("Listing", listingId));

        com.rentit.model.enums.RentalMode parsedMode = com.rentit.model.enums.RentalMode.fromString(rentalMode);
        if (listing.isCarCategory()) {
            if (parsedMode == null) {
                throw new BusinessException("Rental mode is required for car listings (SELF_DRIVE or WITH_DRIVER)", "RENTAL_MODE_REQUIRED", HttpStatus.BAD_REQUEST);
            }
            if (!listing.supportsRentalMode(parsedMode)) {
                throw new BusinessException("Listing does not support requested rental mode: " + parsedMode, "UNSUPPORTED_RENTAL_MODE", HttpStatus.BAD_REQUEST);
            }
        }

        BigDecimal dailyPrice = listing.isCarCategory() ? listing.getPriceForRentalMode(parsedMode) : listing.getPricePerDay();

        BigDecimal securityDeposit = (enableDepositCollection && listing.getSecurityDeposit() != null)
            ? listing.getSecurityDeposit()
            : BigDecimal.ZERO;

        BigDecimal advPct = (advancePct != null) ? advancePct : com.rentit.pricing.PricingCalculator.DEFAULT_ADVANCE_PCT;

        com.rentit.pricing.PricingCalculator.Phase1Quote quote =
            com.rentit.pricing.PricingCalculator.quote(dailyPrice, days, securityDeposit, advPct);

        // Persist booking intent
        com.rentit.model.BookingIntent intent = new com.rentit.model.BookingIntent();
        intent.setRenterId(userId);
        intent.setListingId(listingId);
        intent.setStartDate(startDate);
        intent.setEndDate(endDate);
        intent.setTotalDays((int) days);
        intent.setRentalAmount(quote.base());
        intent.setSecurityDeposit(quote.deposit());
        intent.setTotalAmount(quote.totalAmount());
        intent.setAdvancePct(advPct);
        if (parsedMode != null) {
            intent.setRentalMode(parsedMode.name());
        }
        intent.setStatus("draft");
        intent.setCreatedAt(java.time.Instant.now());

        intent = bookingIntentRepo.save(intent);

        // Build Response Map
        Map<String, Object> response = new java.util.HashMap<>();
        response.put("quote_id", intent.getId().toString());
        if (parsedMode != null) {
            response.put("rental_mode", parsedMode.name());
        }
        response.put("pricing_version", "v1");
        response.put("expires_at", java.time.Instant.now().plus(java.time.Duration.ofMinutes(15)).toString());
        response.put("base_rental", quote.base());
        response.put("platform_fee", quote.platformFee());
        response.put("gst", quote.gstAmount());
        response.put("deposit", quote.deposit());
        response.put("advance_due", quote.advanceAmount());
        response.put("remaining_due", quote.remainingAmount());
        response.put("total_amount", quote.totalAmount());
        response.put("policy_version", "3-tier");

        return ResponseEntity.ok(response);
    }

    @Operation(
        summary     = "Create a Razorpay payment order",
        description = "Creates a Razorpay order for ADVANCE, FINAL, or SECURITY_DEPOSIT " +
                      "payment. Pass the response JSON directly to the Razorpay Checkout JS SDK."
    )
    @ApiResponses({
        @ApiResponse(responseCode = "200", description = "Order created successfully"),
        @ApiResponse(responseCode = "400", description = "Invalid paymentKind or zero amount",
            content = @Content(schema = @Schema(ref = "#/components/schemas/ProblemDetail"))),
        @ApiResponse(responseCode = "404", description = "Booking not found"),
        @ApiResponse(responseCode = "403", description = "Booking does not belong to this renter")
    })
    @PostMapping("/order")
    @PreAuthorize("hasAnyRole('RENTER', 'ADMIN')")
    public ResponseEntity<Map<String, Object>> createOrder(
        @Valid @RequestBody CreateOrderRequest req,
        @AuthenticationPrincipal UserDetails principal
    ) {
        UUID userId    = resolveUserId(principal);
        Booking booking = fetchBookingForUser(req.bookingId(), userId, "RENTER");

        String kind = req.paymentKind() != null
            ? req.paymentKind().toUpperCase()
            : "ADVANCE";

        // P0 Fix: Database-level overlap validation check at payment order creation
        if ("ADVANCE".equals(kind)) {
            boolean hasOverlap = bookingRepo.existsConflictingBooking(
                booking.getListing().getId(),
                booking.getStartDate(),
                booking.getEndDate(),
                List.of(BookingStatus.PENDING, BookingStatus.CONFIRMED, BookingStatus.IN_USE, BookingStatus.COMPLETED),
                booking.getId()
            );
            if (hasOverlap) {
                throw new BusinessException(
                    "These dates are no longer available. Someone else has booked this item.",
                    "DATES_ALREADY_BOOKED",
                    HttpStatus.CONFLICT
                );
            }
        }

        BigDecimal amount = switch (kind) {
            case "ADVANCE"          -> booking.getAdvanceAmount();
            case "FINAL"            -> booking.getRemainingAmount();
            case "SECURITY_DEPOSIT" -> booking.getSecurityDeposit() != null
                                        ? booking.getSecurityDeposit()
                                        : BigDecimal.ZERO;
            default -> throw new BusinessException(
                "Invalid paymentKind: " + kind,
                "INVALID_PAYMENT_KIND"
            );
        };

        if (amount == null || amount.compareTo(BigDecimal.ZERO) <= 0) {
            throw new BusinessException(
                "Payment amount for kind '" + kind + "' is zero or unavailable",
                "ZERO_PAYMENT_AMOUNT"
            );
        }

        JSONObject order;
        try {
            order = razorpayApiTimer.recordCallable(() -> 
                razorpay.createOrder(amount, booking.getId(), kind, "INR")
            );
            // Save the order id to the booking using a new transactional scope
            self.trySaveOrderId(booking.getId(), order.getString("id"));
        } catch (Exception e) {
            throw new BusinessException("Razorpay API failed: " + e.getMessage(), "RAZORPAY_ERROR");
        }

        orderCreatedCounter.increment();

        log.info("Order created: bookingId={} quoteId={} pricingVersion={} kind={} amount=₹{} userId={}",
            booking.getId(), booking.getQuoteId(), booking.getPricingVersion(), kind, amount, userId);

        // Convert JSONObject to Map for clean Jackson serialization
        Map<String, Object> response = jsonToMap(order);
        return ResponseEntity.ok(response);
    }

    // ── POST /api/payments/confirm ────────────────────────────────────────────

    /**
     * Verify the Razorpay payment signature and apply the captured payment.
     *
     * This is the callback endpoint called by the frontend after the Razorpay
     * Checkout JS SDK fires the payment.success event.
     *
     * Flow:
     *   1. Verify HMAC-SHA256 signature (invalid → 400, no DB write)
     *   2. Idempotency check (duplicate → 200 with existing status)
     *   3. Create Payment record
     *   4. Delegate to BookingEscrowService.applyPayment()
     *
     * @return updated booking escrow status
     */
    @Operation(
        summary     = "Confirm a captured payment",
        description = "Verifies the Razorpay HMAC-SHA256 signature and applies the payment " +
                      "to the escrow state machine. MUST be called from your backend after " +
                      "the Razorpay Checkout JS fires payment.success — never from the frontend directly."
    )
    @ApiResponses({
        @ApiResponse(responseCode = "200", description = "Payment applied to escrow"),
        @ApiResponse(responseCode = "400", description = "Invalid signature — do not retry"),
        @ApiResponse(responseCode = "409", description = "Payment already applied (idempotent 200)")
    })
    @PostMapping("/confirm")
    @PreAuthorize("hasAnyRole('RENTER', 'ADMIN')")
    public ResponseEntity<Map<String, Object>> confirmPayment(
        @Valid @RequestBody ConfirmPaymentRequest req,
        @AuthenticationPrincipal UserDetails principal
    ) {
        UUID userId    = resolveUserId(principal);
        Booking booking = fetchBookingForUser(req.bookingId(), userId, "RENTER");

        // ── Signature verification (must happen before any DB write) ───────────
        boolean valid = razorpay.verifyPaymentSignature(
            req.razorpayOrderId(),
            req.razorpayPaymentId(),
            req.razorpaySignature()
        );

        if (!valid) {
            paymentFailedCounter.increment();
            log.warn("Invalid payment signature: bookingId={} userId={}",
                req.bookingId(), userId);
            throw new BusinessException(
                "Payment signature verification failed. Do not retry — contact support.",
                "INVALID_PAYMENT_SIGNATURE",
                org.springframework.http.HttpStatus.BAD_REQUEST
            );
        }

        // ── Idempotency check ──────────────────────────────────────────────────
        if (paymentRepo.existsByRazorpayPaymentId(req.razorpayPaymentId())) {
            log.info("Duplicate confirmPayment call — paymentId={} already processed",
                req.razorpayPaymentId());
            return ResponseEntity.ok(Map.of(
                "status",    "ALREADY_APPLIED",
                "bookingId", booking.getId(),
                "escrowStatus", booking.getEscrowStatus()
            ));
        }

        // ── Create and persist Payment record ──────────────────────────────────
        PaymentKind kind;
        try {
            kind = PaymentKind.valueOf(req.paymentKind() != null ? req.paymentKind().toUpperCase() : "");
        } catch (IllegalArgumentException | NullPointerException e) {
            throw new BusinessException("Invalid paymentKind: '" + req.paymentKind() + "'", "INVALID_PAYMENT_KIND");
        }

        Payment payment = new Payment();
        payment.setRazorpayOrderId(req.razorpayOrderId());
        payment.setRazorpayPaymentId(req.razorpayPaymentId());
        payment.setKind(kind);
        payment.setStatus("CAPTURED");

        // Resolve amount from booking (source of truth — never trust client-sent amount)
        payment.setAmount(kind == PaymentKind.ADVANCE
            ? booking.getAdvanceAmount()
            : booking.getRemainingAmount());

        try {
            // Apply payment synchronously inside a transaction
            self.tryApplyPayment(booking.getId(), payment);
        } catch (org.springframework.dao.DataIntegrityViolationException e) {
            // If the unique constraint violation is for the razorpay_payment_id,
            // check if the payment has already been successfully inserted by a concurrent thread.
            if (paymentRepo.existsByRazorpayPaymentId(req.razorpayPaymentId())) {
                log.info("Concurrent payment confirmation succeeded on another thread — paymentId={} already processed",
                    req.razorpayPaymentId());
                return ResponseEntity.ok(Map.of(
                    "status",    "ALREADY_APPLIED",
                    "bookingId", booking.getId(),
                    "escrowStatus", booking.getEscrowStatus()
                ));
            }

            log.error("CONCURRENCY DATE CONFLICT DETECTED. Overlapping dates booked. Triggering auto-refund for paymentId={} bookingId={}",
                req.razorpayPaymentId(), booking.getId(), e);

            // Execute PG auto-refund immediately (outside database transaction)
            try {
                razorpay.createRefund(
                    req.razorpayPaymentId(),
                    payment.getAmount(),
                    "concurrency_date_conflict",
                    booking.getId()
                );
            } catch (Exception refundEx) {
                log.error("CRITICAL: Failed to auto-refund conflict bookingId={}. Renter funds may be orphaned: {}",
                    booking.getId(), refundEx.getMessage(), refundEx);
            }

            // Update booking to CANCELLED/REFUNDED in a new transaction
            self.markBookingAsCancelledConflict(booking.getId(), req.razorpayPaymentId());

            return ResponseEntity.status(org.springframework.http.HttpStatus.CONFLICT).body(Map.of(
                "status", "CONFLICT",
                "message", "The selected dates were reserved by another payment. A full refund has been automatically initiated.",
                "bookingId", booking.getId()
            ));
        }

        paymentConfirmedCounter.increment();

        log.info("Payment confirmed: bookingId={} quoteId={} pricingVersion={} kind={} userId={}",
            booking.getId(), booking.getQuoteId(), booking.getPricingVersion(), kind, userId);

        Booking updatedBooking = bookingRepo.findById(booking.getId()).orElse(booking);

        return ResponseEntity.ok(Map.of(
            "status",       "APPLIED",
            "bookingId",    updatedBooking.getId(),
            "paymentKind",  kind,
            "escrowStatus", updatedBooking.getEscrowStatus()
        ));
    }

    @org.springframework.transaction.annotation.Transactional
    public void tryApplyPayment(UUID bookingId, Payment payment) {
        Booking booking = bookingRepo.findById(bookingId)
            .orElseThrow(() -> BusinessException.notFound("Booking", bookingId));

        payment.setBooking(booking);
        paymentRepo.save(payment);

        booking.setRazorpayPaymentId(payment.getRazorpayPaymentId());
        booking.setPaymentStatus("CAPTURED");

        escrowService.applyPayment(booking, payment);
        notificationService.notifyPaymentCaptured(booking, payment);
        bookingRepo.save(booking);
    }

    @org.springframework.transaction.annotation.Transactional
    public void trySaveOrderId(UUID bookingId, String orderId) {
        Booking booking = bookingRepo.findById(bookingId)
            .orElseThrow(() -> BusinessException.notFound("Booking", bookingId));
        booking.setRazorpayOrderId(orderId);
        bookingRepo.save(booking);
    }

    @org.springframework.transaction.annotation.Transactional
    public void markBookingAsCancelledConflict(UUID bookingId, String razorpayPaymentId) {
        Booking booking = bookingRepo.findById(bookingId).orElse(null);
        if (booking == null) return;
        booking.setBookingStatus(BookingStatus.CANCELLED);
        booking.setEscrowStatus(EscrowStatus.REFUNDED);
        booking.setPaymentStatus("REFUNDED");
        booking.setRazorpayPaymentId(razorpayPaymentId);
        bookingRepo.save(booking);
    }

    // ── GET /api/payments/escrow/{bookingId} ──────────────────────────────────

    /**
     * Get the full escrow summary for a booking.
     *
     * Access rules:
     *   - RENTER: only their own bookings
     *   - OWNER:  only bookings on their listings
     *   - ADMIN:  any booking
     */
    @Operation(
        summary     = "Get escrow summary for a booking",
        description = "Returns current escrow status, amounts, and dispute window expiry. " +
                      "Accessible to the renter, the listing owner, and admins."
    )
    @ApiResponse(responseCode = "200", description = "Escrow summary")
    @ApiResponse(responseCode = "403", description = "User is not the renter or owner")
    @GetMapping("/escrow/{bookingId}")
    @PreAuthorize("hasAnyRole('RENTER', 'OWNER', 'ADMIN')")
    public ResponseEntity<EscrowSummaryResponse> getEscrowSummary(
        @PathVariable UUID bookingId,
        @AuthenticationPrincipal UserDetails principal
    ) {
        UUID userId    = resolveUserId(principal);
        Booking booking = bookingRepo.findById(bookingId)
            .orElseThrow(() -> BusinessException.notFound("Booking", bookingId));

        // Authorization: user must be renter, owner, or admin
        enforceEscrowAccess(booking, userId);

        BigDecimal totalCollected = BigDecimal.ZERO;
        if (booking.getAdvanceAmount() != null)
            totalCollected = totalCollected.add(booking.getAdvanceAmount());
        if (booking.getRemainingAmount() != null)
            totalCollected = totalCollected.add(booking.getRemainingAmount());

        boolean windowOpen = booking.getDisputeWindowEndsAt() != null
            && Instant.now().isBefore(booking.getDisputeWindowEndsAt());

        EscrowSummaryResponse summary = new EscrowSummaryResponse(
            booking.getId(),
            booking.getEscrowStatus(),
            booking.getAdvanceAmount(),
            booking.getRemainingAmount(),
            booking.getSecurityDeposit(),
            booking.getPlatformFee(),
            booking.getGstAmount(),
            totalCollected,
            booking.getDisputeWindowEndsAt(),
            windowOpen
        );

        return ResponseEntity.ok(summary);
    }

    // ── POST /api/payments/refund ─────────────────────────────────────────────

    /**
     * Admin-initiated refund (outside of dispute flow).
     * Use for: confirmed cancellations, direct renter requests, system errors.
     *
     * For dispute-driven refunds, use DisputeController.resolveDispute().
     */
    @Operation(
        summary     = "Admin: issue a direct refund",
        description = "Admin-only. Issues a Razorpay refund outside the dispute flow. " +
                      "For dispute-driven refunds, use POST /api/disputes/{id}/resolve."
    )
    @ApiResponse(responseCode = "200", description = "Refund initiated")
    @ApiResponse(responseCode = "409", description = "Escrow already paid out or refunded")
    @PostMapping("/refund")
    @PreAuthorize("hasRole('ADMIN')")
    public ResponseEntity<Map<String, Object>> issueRefund(
        @Valid @RequestBody RefundRequest req
    ) {
        Booking booking = bookingRepo.findById(req.bookingId())
            .orElseThrow(() -> BusinessException.notFound("Booking", req.bookingId()));

        // Guard: don't refund already-paid-out or refunded bookings
        if (booking.getEscrowStatus() == EscrowStatus.PAID_OUT) {
            throw BusinessException.conflict(
                "Cannot refund a booking that has already been paid out to the owner",
                "ESCROW_ALREADY_PAID_OUT"
            );
        }
        if (booking.getEscrowStatus() == EscrowStatus.REFUNDED) {
            throw BusinessException.conflict(
                "Booking has already been refunded",
                "ESCROW_ALREADY_REFUNDED"
            );
        }

        String refundId = razorpay.createRefund(
            req.razorpayPaymentId(),
            req.amount(),
            req.reason(),
            req.bookingId()
        );

        escrowService.processFullRefund(booking, req.amount(), req.reason(), refundId);

        log.info("Admin refund issued: bookingId={} amount=₹{} refundId={}",
            req.bookingId(), req.amount(), refundId);

        return ResponseEntity.ok(Map.of(
            "status",       "REFUND_INITIATED",
            "bookingId",    req.bookingId(),
            "razorpayRefundId", refundId,
            "amount",       req.amount()
        ));
    }

    private UUID resolveUserId(UserDetails principal) {
        String username = principal.getUsername();
        try {
            // Try parsing as UUID first (some clients might send UUID)
            return UUID.fromString(username);
        } catch (IllegalArgumentException e) {
            // If not a UUID, it must be an email
            return userRepo.findByEmail(username)
                .map(com.rentit.model.User::getId)
                .orElseThrow(() -> BusinessException.notFound("User", username));
        }
    }

    // ── Private helpers ───────────────────────────────────────────────────────

    /**
     * Fetch booking and verify the requesting user has the right access.
     *
     * @param role  "RENTER" → must match booking's renter
     */
    private Booking fetchBookingForUser(UUID bookingId, UUID userId, String role) {
        Booking booking = bookingRepo.findById(bookingId)
            .orElseThrow(() -> BusinessException.notFound("Booking", bookingId));

        boolean isAdmin = org.springframework.security.core.context.SecurityContextHolder.getContext()
            .getAuthentication()
            .getAuthorities()
            .stream()
            .anyMatch(a -> a.getAuthority().equals("ROLE_ADMIN"));

        if (isAdmin) {
            return booking;
        }

        if ("RENTER".equals(role)) {
            UUID renterId = booking.getRenter() != null ? booking.getRenter().getId() : null;
            if (renterId == null || !renterId.equals(userId)) {
                throw BusinessException.forbidden(
                    "You do not have access to booking: " + bookingId
                );
            }
        }
        return booking;
    }

    private void enforceEscrowAccess(Booking booking, UUID userId) {
        boolean isAdmin = org.springframework.security.core.context.SecurityContextHolder.getContext()
            .getAuthentication()
            .getAuthorities()
            .stream()
            .anyMatch(a -> a.getAuthority().equals("ROLE_ADMIN"));

        if (isAdmin) {
            return;
        }

        UUID renterId = booking.getRenter() != null
            ? booking.getRenter().getId() : null;
        UUID ownerId  = booking.getListing() != null
            && booking.getListing().getOwner() != null
            ? booking.getListing().getOwner().getId() : null;

        if (!userId.equals(renterId) && !userId.equals(ownerId)) {
            throw BusinessException.forbidden(
                "You do not have access to escrow details for booking: " + booking.getId()
            );
        }
    }

    @SuppressWarnings("unchecked")
    private Map<String, Object> jsonToMap(JSONObject json) {
        return MAPPER.convertValue(
            new org.json.JSONObject(json.toString()).toMap(),
            Map.class
        );
    }
}
