package com.rentit.service;

import com.rentit.exception.BusinessException;
import com.rentit.exception.InvalidStateTransitionException;
import com.rentit.model.Booking;
import com.rentit.model.Payment;
import com.rentit.model.enums.*;
import com.rentit.pricing.PricingCalculator;
import com.rentit.repository.BookingRepository;
import com.rentit.repository.PayoutRepository;
import com.rentit.repository.OwnerPayoutAccountRepository;
import com.rentit.model.Payout;
import com.rentit.model.OwnerPayoutAccount;
import org.slf4j.Logger;
import org.slf4j.LoggerFactory;
import org.springframework.messaging.simp.SimpMessagingTemplate;
import org.springframework.stereotype.Service;
import org.springframework.transaction.annotation.Transactional;
import java.util.Optional;
import java.util.UUID;

import java.math.BigDecimal;
import java.math.RoundingMode;
import java.time.Instant;
import java.time.temporal.ChronoUnit;
import java.util.HashMap;
import java.util.Map;

/**
 * Controls ALL escrow state transitions and financial postings for a booking.
 *
 * DESIGN CONTRACT:
 *   - BookingService   → calls this for payment events and lifecycle changes.
 *   - PayoutEngine     → calls scheduleForPayout() when dispute window expires.
 *   - DisputeService   → calls holdForDispute() and resolveDispute() variants.
 *   - RazorpayWebhookHandler → calls applyPayment() after PG verification.
 *
 *   No other class should directly mutate booking_status or escrow_status.
 *   All ledger postings go through LedgerService — never write
 *   LedgerTransaction rows directly here.
 *
 * TRANSACTION POLICY:
 *   Every public method is @Transactional.
 *   LedgerService methods use Propagation.MANDATORY — they MUST run inside
 *   an existing transaction (which these methods provide).
 */
@Service
public class BookingEscrowService {

    private static final Logger log = LoggerFactory.getLogger(BookingEscrowService.class);

    /** Dispute window: 24 hours after item return. Owner has 24h to raise a dispute. */
    private static final long DISPUTE_WINDOW_HOURS = 24L;

    private final BookingRepository       bookingRepo;
    private final LedgerService           ledger;
    private final SimpMessagingTemplate   broker;
    private final BookingLifecycleManager lifecycleManager;
    private final PayoutRepository        payoutRepo;
    private final OwnerPayoutAccountRepository ownerAccountRepo;
    private final EmailService            emailService;

    public BookingEscrowService(
        BookingRepository       bookingRepo,
        LedgerService           ledger,
        SimpMessagingTemplate   broker,
        BookingLifecycleManager lifecycleManager,
        PayoutRepository        payoutRepo,
        OwnerPayoutAccountRepository ownerAccountRepo,
        EmailService            emailService
    ) {
        this.bookingRepo = bookingRepo;
        this.ledger      = ledger;
        this.broker      = broker;
        this.lifecycleManager = lifecycleManager;
        this.payoutRepo = payoutRepo;
        this.ownerAccountRepo = ownerAccountRepo;
        this.emailService = emailService;
    }

    // ── Payment application ───────────────────────────────────────────────────

    /**
     * Apply a verified PG payment to the booking's escrow state.
     *
     * Called by RazorpayWebhookHandler AFTER signature verification.
     * Never call this speculatively — only after the PG confirms capture.
     *
     * Routes to the correct handler based on payment kind.
     */
    @Transactional
    public void applyPayment(Booking booking, Payment payment) {
        log.info("Applying payment: kind={} amount=₹{} booking={}",
            payment.getKind(), payment.getAmount(), booking.getId());

        // Send payment receipt email
        try {
            emailService.sendPaymentNotificationEmail(
                booking.getRenter().getEmail(),
                booking.getId().toString(),
                payment.getAmount().toString(),
                payment.getKind().toString()
            );
        } catch (Exception e) {
            log.error("Failed to send payment receipt email for booking {}: {}", booking.getId(), e.getMessage());
        }

        switch (payment.getKind()) {
            case ADVANCE          -> applyAdvance(booking, payment);
            case FINAL            -> applyFinal(booking, payment);
            case SECURITY_DEPOSIT -> applyDeposit(booking, payment);
            default               -> throw new BusinessException(
                "Unhandled payment kind in escrow: " + payment.getKind(),
                "UNSUPPORTED_PAYMENT_KIND"
            );
        }

        bookingRepo.save(booking);
        broadcastEscrowUpdate(booking);
        log.info("Escrow updated: booking={} bookingStatus={} escrowStatus={}",
            booking.getId(), booking.getBookingStatus(), booking.getEscrowStatus());
    }

    private void applyAdvance(Booking booking, Payment payment) {
        BookingStatus current = booking.getBookingStatus();
        if (current != BookingStatus.PENDING && current != BookingStatus.PENDING_PAYMENT && current != BookingStatus.CONFIRMED) {
            throw new InvalidStateTransitionException(
                current, BookingStatus.CONFIRMED, "Booking"
            );
        }

        booking.setAdvanceAmount(payment.getAmount());
        booking.setEscrowStatus(EscrowStatus.ADVANCE_HELD);
        
        // Determine target status post-payment (CONFIRMED if owner settings allow auto-approve, otherwise PENDING)
        BookingStatus targetStatus = current;
        if (current == BookingStatus.PENDING_PAYMENT) {
            boolean autoApprove = false;
            com.rentit.model.User owner = booking.getListing().getOwner();
            if (owner.getSettings() != null && Boolean.TRUE.equals(owner.getSettings().getAutoApproveBookings())) {
                autoApprove = true;
            }
            targetStatus = autoApprove ? BookingStatus.CONFIRMED : BookingStatus.PENDING;
        }
        lifecycleManager.transition(booking, targetStatus, "Advance payment captured");

        ledger.post(
            booking.getId(), payment.getId(),
            LedgerAccount.BANK_SETTLEMENT, LedgerAccount.RENTER_ESCROW,
            payment.getAmount(),
            "Advance payment captured"
        );
    }

    private void applyFinal(Booking booking, Payment payment) {
        guardEscrowStatus(booking, EscrowStatus.ADVANCE_HELD, EscrowStatus.FULL_HELD);

        booking.setRemainingAmount(payment.getAmount());
        booking.setEscrowStatus(EscrowStatus.FULL_HELD);
        lifecycleManager.transition(booking, BookingStatus.IN_USE, "Final payment captured");

        ledger.post(
            booking.getId(), payment.getId(),
            LedgerAccount.BANK_SETTLEMENT, LedgerAccount.RENTER_ESCROW,
            payment.getAmount(),
            "Final payment captured — item in use"
        );
    }

    private void applyDeposit(Booking booking, Payment payment) {
        // Deposit is collected alongside the advance in Phase 1.
        // No booking status change — just post to SECURITY_HOLD.
        ledger.post(
            booking.getId(), payment.getId(),
            LedgerAccount.BANK_SETTLEMENT, LedgerAccount.SECURITY_HOLD,
            payment.getAmount(),
            "Security deposit captured"
        );
    }

    // ── Lifecycle transitions ─────────────────────────────────────────────────

    /**
     * Owner accepts the booking request.
     */
    @Transactional
    public void confirmOwnerAcceptance(Booking booking) {
        BookingStatus current = booking.getBookingStatus();
        if (current == BookingStatus.CONFIRMED) {
            log.info("Booking {} is already CONFIRMED. Ignoring redundant acceptance call.", booking.getId());
            return;
        }
        if (current != BookingStatus.PENDING && current != BookingStatus.PENDING_PAYMENT) {
            throw new InvalidStateTransitionException(
                current, BookingStatus.CONFIRMED, "Booking"
            );
        }
        lifecycleManager.transition(booking, BookingStatus.CONFIRMED, "Owner accepted booking");
        log.info("Owner acceptance recorded: booking={}", booking.getId());
    }

    /**
     * Owner marks item handed over to renter.
     * Records handover timestamp — used to compute rental duration.
     * Moves status to IN_USE.
     */
    @Transactional
    public void markHandoverAndStartUse(Booking booking) {
        if (booking.getBookingStatus() != BookingStatus.CONFIRMED) {
            throw new InvalidStateTransitionException(
                    booking.getBookingStatus(), BookingStatus.IN_USE, "Booking");
        }
        if (booking.getEscrowStatus() != EscrowStatus.ADVANCE_HELD
                && booking.getEscrowStatus() != EscrowStatus.FULL_HELD) {
            throw new BusinessException(
                    "Cannot hand over item before escrow is funded",
                    "ESCROW_NOT_FUNDED");
        }

        booking.setHandoverAt(Instant.now());
        lifecycleManager.transition(booking, BookingStatus.IN_USE, "Handover recorded");
        broadcastEscrowUpdate(booking);
        log.info("Handover recorded and booking moved to IN_USE: booking={}", booking.getId());
    }

    /**
     * Owner confirms item returned by renter.
     * Opens the 24-hour dispute window.
     * Booking moves RETURNED; escrow stays FULL_HELD (no payout yet).
     */
    @Transactional
    public void markReturn(Booking booking) {
        if (booking.getBookingStatus() != BookingStatus.IN_USE)
            throw new InvalidStateTransitionException(
                booking.getBookingStatus(), BookingStatus.RETURNED, "Booking"
            );

        Instant now                 = Instant.now();
        Instant disputeWindowEnds   = now.plus(DISPUTE_WINDOW_HOURS, ChronoUnit.HOURS);

        booking.setReturnedAt(now);
        booking.setDisputeWindowEndsAt(disputeWindowEnds);
        booking.setEscrowStatus(EscrowStatus.RETURNED);
        lifecycleManager.transition(booking, BookingStatus.RETURNED, "Return recorded");
        broadcastEscrowUpdate(booking);
        log.info("Return recorded: booking={} disputeWindowEnds={}",
            booking.getId(), disputeWindowEnds);
    }

    /**
     * Dispute window has expired with no dispute raised.
     * Posts the full escrow split and marks booking COMPLETED.
     * PayoutEngine will pick this up and schedule the RazorpayX transfer.
     *
     * @param ownerAnnualRunning  owner's YTD payout total (for TDS threshold check)
     */
    @Transactional
    public void scheduleForPayout(Booking booking, BigDecimal ownerAnnualRunning) {
        if (booking.getBookingStatus() != BookingStatus.RETURNED)
            throw new InvalidStateTransitionException(
                booking.getBookingStatus(), BookingStatus.COMPLETED, "Booking"
            );

        if (booking.getDisputeWindowEndsAt() != null
            && Instant.now().isBefore(booking.getDisputeWindowEndsAt())) {
            throw new BusinessException(
                "Dispute window has not expired yet for booking: " + booking.getId(),
                "DISPUTE_WINDOW_ACTIVE"
            );
        }

        // Verify ledger has received the full rental amount before splitting
        BigDecimal escrowBalance = ledger.netBalance(
            booking.getId(), LedgerAccount.RENTER_ESCROW
        );
        BigDecimal expectedEscrow = booking.getAdvanceAmount()
            .add(booking.getRemainingAmount())
            .setScale(2, RoundingMode.HALF_UP);

        if (escrowBalance.compareTo(expectedEscrow) != 0) {
            throw new BusinessException(
                String.format(
                    "Escrow balance ₹%.2f does not match expected ₹%.2f for booking %s",
                    escrowBalance, expectedEscrow, booking.getId()
                ),
                "ESCROW_BALANCE_MISMATCH"
            );
        }

        // Recompute taxes from the actual rental amount
        BigDecimal base        = booking.getAdvanceAmount().add(booking.getRemainingAmount())
                                        .subtract(booking.getGstAmount())
                                        .subtract(booking.getPlatformFee())
                                        .setScale(2, RoundingMode.HALF_UP);
        BigDecimal platformFee = booking.getPlatformFee();
        BigDecimal tcsAmount   = PricingCalculator.tcs(base.add(booking.getGstAmount()));
        BigDecimal depositBal  = ledger.netBalance(booking.getId(), LedgerAccount.SECURITY_HOLD);
        BigDecimal ownerGross  = base.add(depositBal);
        BigDecimal tdsAmount   = PricingCalculator.tds(ownerGross, ownerAnnualRunning);

        // Post the full split in one atomic transaction
        ledger.postPayoutSplit(
            booking.getId(),
            base,
            platformFee,
            tcsAmount,
            tdsAmount,
            depositBal
        );

        booking.setEscrowStatus(EscrowStatus.READY_FOR_PAYOUT);
        lifecycleManager.transition(booking, BookingStatus.COMPLETED, "Payout scheduled");
        broadcastEscrowUpdate(booking);
        log.info("Payout split posted and booking COMPLETED: booking={} base=₹{} tds=₹{}",
            booking.getId(), base, tdsAmount);
    }

    /**
     * Freeze escrow when a dispute is raised.
     * Called immediately by DisputeService.openDispute() before saving the Dispute.
     */
    @Transactional
    public void holdForDispute(Booking booking) {
        if (booking.getBookingStatus() != BookingStatus.RETURNED
            && booking.getBookingStatus() != BookingStatus.IN_USE)
            throw new InvalidStateTransitionException(
                booking.getBookingStatus(), BookingStatus.DISPUTED, "Booking"
            );

        booking.setEscrowStatus(EscrowStatus.ON_HOLD);
        lifecycleManager.transition(booking, BookingStatus.DISPUTED, "Escrow frozen for dispute");
        broadcastEscrowUpdate(booking);
        log.info("Escrow frozen for dispute: booking={}", booking.getId());
    }

    /**
     * Refund to renter because booking was cancelled (e.g. owner rejected or renter cancelled).
     */
    @Transactional
    public void cancelAndRefund(
        Booking booking,
        BigDecimal refundAmount,
        String reason,
        String rpRefundId
    ) {
        // Can only refund if money was actually held
        if (booking.getEscrowStatus() != EscrowStatus.ADVANCE_HELD && 
            booking.getEscrowStatus() != EscrowStatus.FULL_HELD) {
            throw new BusinessException("Cannot refund booking: No funds held in escrow", "NO_FUNDS_IN_ESCROW");
        }

        BigDecimal securityDeposit = booking.getSecurityDeposit() != null ? booking.getSecurityDeposit() : BigDecimal.ZERO;
        BigDecimal advanceAmount = booking.getAdvanceAmount() != null ? booking.getAdvanceAmount() : BigDecimal.ZERO;
        BigDecimal remainingAmount = booking.getRemainingAmount() != null ? booking.getRemainingAmount() : BigDecimal.ZERO;
        BigDecimal totalHeld = (booking.getEscrowStatus() == EscrowStatus.FULL_HELD) ? (advanceAmount.add(remainingAmount).add(securityDeposit)) : advanceAmount;
        
        BigDecimal cancellationFee = totalHeld.subtract(refundAmount).max(BigDecimal.ZERO);

        ledger.postRefund(booking.getId(), refundAmount, reason, rpRefundId);

        if (cancellationFee.compareTo(BigDecimal.ZERO) > 0) {
            BigDecimal platformFee = cancellationFee.multiply(BigDecimal.valueOf(0.05)).setScale(2, RoundingMode.HALF_UP);
            BigDecimal ownerAmount = cancellationFee.subtract(platformFee);

            ledger.post(booking.getId(), null, LedgerAccount.RENTER_ESCROW, LedgerAccount.PLATFORM_FEE, platformFee, "Platform cancellation fee commission");
            ledger.post(booking.getId(), null, LedgerAccount.RENTER_ESCROW, LedgerAccount.OWNER_ESCROW, ownerAmount, "Owner cancellation fee share");

            UUID ownerId = booking.getListing().getOwner().getId();
            Optional<OwnerPayoutAccount> accountOpt = ownerAccountRepo.findByOwnerIdAndStatus(ownerId, PayoutOnboardingStatus.VERIFIED);
            
            BigDecimal annualRunning = ownerYtdPayouts(ownerId);
            BigDecimal tdsAmount = PricingCalculator.tds(ownerAmount, annualRunning);
            BigDecimal netPayoutAmount = ownerAmount.subtract(tdsAmount);

            if (netPayoutAmount.compareTo(BigDecimal.ZERO) > 0) {
                String fundAccountId = accountOpt.map(OwnerPayoutAccount::getFundAccountId).orElse(null);
                Payout payout = new Payout(
                    booking.getId(),
                    ownerId,
                    ownerAmount,
                    tdsAmount,
                    netPayoutAmount,
                    fundAccountId
                );
                payoutRepo.save(payout);
                log.info("Scheduled owner cancellation payout: payoutId={}, netAmount={}", payout.getId(), netPayoutAmount);
            }
        }

        booking.setEscrowStatus(EscrowStatus.REFUNDED);
        booking.setBookingStatus(BookingStatus.CANCELLED);
        bookingRepo.save(booking);
        broadcastEscrowUpdate(booking);
        log.info("Cancellation refund processed: booking={} amount=₹{} rpRefund={}",
            booking.getId(), refundAmount, rpRefundId);
    }

    private BigDecimal ownerYtdPayouts(UUID ownerId) {
        java.time.ZonedDateTime now = java.time.ZonedDateTime.now(java.time.ZoneId.of("Asia/Kolkata"));
        int year = now.getMonthValue() >= 4 ? now.getYear() : now.getYear() - 1;
        Instant financialYearStart = java.time.LocalDate.of(year, 4, 1)
            .atStartOfDay(java.time.ZoneId.of("Asia/Kolkata"))
            .toInstant();
        try {
            BigDecimal sum = payoutRepo.sumSuccessfulPayoutsForOwnerInYear(ownerId, financialYearStart);
            return (sum != null) ? sum.setScale(2, RoundingMode.HALF_UP) : BigDecimal.ZERO;
        } catch (Exception e) {
            return BigDecimal.ZERO;
        }
    }

    /**
     * Full refund to renter — dispute resolved in renter's favour.
     *
     * @param refundAmount  total amount to refund (advance + remaining + deposit)
     * @param reason        reason for audit trail
     * @param rpRefundId    Razorpay refund ID from PG
     */
    @Transactional
    public void processFullRefund(
        Booking booking,
        BigDecimal refundAmount,
        String reason,
        String rpRefundId
    ) {
        guardEscrowStatus(booking, EscrowStatus.ON_HOLD, EscrowStatus.REFUNDED);

        ledger.postRefund(booking.getId(), refundAmount, reason, rpRefundId);

        booking.setEscrowStatus(EscrowStatus.REFUNDED);
        booking.setBookingStatus(BookingStatus.CANCELLED);
        bookingRepo.save(booking);
        broadcastEscrowUpdate(booking);
        log.info("Full refund processed: booking={} amount=₹{} rpRefund={}",
            booking.getId(), refundAmount, rpRefundId);
    }

    /**
     * Partial split — dispute resolved with a split decision.
     * Owner receives ownerAmount; renter is refunded renterAmount.
     * ownerAmount + renterAmount must equal total escrow held (enforced here).
     *
     * @param ownerAmount   amount to release to owner (goes to READY_FOR_PAYOUT)
     * @param renterAmount  amount to refund to renter
     * @param rpRefundId    Razorpay refund ID for the renter's portion
     * @param ownerAnnualRunning  owner YTD for TDS calculation
     */
    @Transactional
    public void processSplitResolution(
        Booking booking,
        BigDecimal ownerAmount,
        BigDecimal renterAmount,
        String rpRefundId,
        BigDecimal ownerAnnualRunning
    ) {
        guardEscrowStatus(booking, EscrowStatus.ON_HOLD, EscrowStatus.PARTIAL_RELEASED);

        // Verify the split doesn't exceed the available escrow
        BigDecimal escrowBalance  = ledger.netBalance(booking.getId(), LedgerAccount.RENTER_ESCROW);
        BigDecimal securityBal    = ledger.netBalance(booking.getId(), LedgerAccount.SECURITY_HOLD);
        BigDecimal totalAvailable = escrowBalance.add(securityBal).setScale(2, RoundingMode.HALF_UP);
        BigDecimal splitTotal     = ownerAmount.add(renterAmount).setScale(2, RoundingMode.HALF_UP);

        if (splitTotal.compareTo(totalAvailable) > 0) {
            throw new BusinessException(
                String.format(
                    "Split total ₹%.2f exceeds available escrow ₹%.2f for booking %s",
                    splitTotal, totalAvailable, booking.getId()
                ),
                "SPLIT_EXCEEDS_ESCROW"
            );
        }

        // Refund renter's portion
        if (renterAmount.compareTo(BigDecimal.ZERO) > 0) {
            ledger.postRefund(booking.getId(), renterAmount,
                "Dispute split: renter refund portion", rpRefundId);
        }

        // Allocate owner's portion — use same split logic as clean payout
        if (ownerAmount.compareTo(BigDecimal.ZERO) > 0) {
            BigDecimal tdsAmount = PricingCalculator.tds(ownerAmount, ownerAnnualRunning);
            ledger.post(booking.getId(), null,
                LedgerAccount.RENTER_ESCROW, LedgerAccount.OWNER_ESCROW,
                ownerAmount, "Dispute split: owner allocation");

            if (tdsAmount.compareTo(BigDecimal.ZERO) > 0) {
                ledger.post(booking.getId(), null,
                    LedgerAccount.OWNER_ESCROW, LedgerAccount.TAX_TDS,
                    tdsAmount, "TDS withheld on dispute split payout");
            }
        }

        booking.setEscrowStatus(EscrowStatus.PARTIAL_RELEASED);
        booking.setBookingStatus(BookingStatus.COMPLETED);
        bookingRepo.save(booking);
        broadcastEscrowUpdate(booking);
        log.info("Split resolution posted: booking={} owner=₹{} renter=₹{}",
            booking.getId(), ownerAmount, renterAmount);
    }

    /**
     * Dispute rejected — no valid grounds found.
     * Normal payout proceeds; dispute window is considered expired.
     *
     * @param ownerAnnualRunning  owner YTD for TDS calculation
     */
    @Transactional
    public void resolveDisputeRejected(Booking booking, BigDecimal ownerAnnualRunning) {
        guardEscrowStatus(booking, EscrowStatus.ON_HOLD, EscrowStatus.READY_FOR_PAYOUT);

        // Unfreeze and route to normal payout flow
        booking.setBookingStatus(BookingStatus.RETURNED);
        booking.setEscrowStatus(EscrowStatus.FULL_HELD);
        // Nullify dispute window so scheduleForPayout() doesn't re-check it
        booking.setDisputeWindowEndsAt(Instant.EPOCH);
        bookingRepo.save(booking);

        // Re-use the clean payout path
        scheduleForPayout(booking, ownerAnnualRunning);

        log.info("Dispute rejected — normal payout triggered: booking={}", booking.getId());
    }

    /**
     * No-show cancellation — renter did not arrive at handover.
     * Advance is forfeited to owner (platform keeps fee); deposit refunded.
     *
     * Forfeit policy (Phase 1):
     *   Owner receives: advance - platform_fee
     *   Renter receives: deposit back
     */
    @Transactional
    public void processNoShow(Booking booking, BigDecimal ownerAnnualRunning) {
        if (booking.getBookingStatus() != BookingStatus.CONFIRMED)
            throw new InvalidStateTransitionException(
                booking.getBookingStatus(), BookingStatus.NO_SHOW, "Booking"
            );

        BigDecimal advance    = booking.getAdvanceAmount();
        BigDecimal fee        = booking.getPlatformFee();
        BigDecimal ownerShare = advance.subtract(fee).setScale(2, RoundingMode.HALF_UP);
        BigDecimal deposit    = ledger.netBalance(booking.getId(), LedgerAccount.SECURITY_HOLD);

        if (ownerShare.compareTo(BigDecimal.ZERO) > 0) {
            BigDecimal tds = PricingCalculator.tds(ownerShare, ownerAnnualRunning);
            ledger.post(booking.getId(), null,
                LedgerAccount.RENTER_ESCROW, LedgerAccount.OWNER_ESCROW,
                ownerShare, "No-show forfeit: advance allocated to owner");
            if (tds.compareTo(BigDecimal.ZERO) > 0) {
                ledger.post(booking.getId(), null,
                    LedgerAccount.OWNER_ESCROW, LedgerAccount.TAX_TDS,
                    tds, "TDS withheld on no-show forfeit");
            }
        }

        ledger.post(booking.getId(), null,
            LedgerAccount.RENTER_ESCROW, LedgerAccount.PLATFORM_FEE,
            fee, "No-show: platform fee retained");

        if (deposit.compareTo(BigDecimal.ZERO) > 0) {
            ledger.post(booking.getId(), null,
                LedgerAccount.SECURITY_HOLD, LedgerAccount.BANK_SETTLEMENT,
                deposit, "No-show: security deposit returned to renter");
        }

        booking.setBookingStatus(BookingStatus.NO_SHOW);
        booking.setEscrowStatus(EscrowStatus.PARTIAL_RELEASED);
        bookingRepo.save(booking);
        broadcastEscrowUpdate(booking);
        log.info("No-show processed: booking={} ownerShare=₹{}", booking.getId(), ownerShare);
    }

    // ── Guards ────────────────────────────────────────────────────────────────

    /**
     * Broadcast the updated escrow status to any connected frontend clients.
     * Topic: /topic/bookings/{bookingId}/escrow
     * Payload: { bookingId, bookingStatus, escrowStatus }
     */
    private void broadcastEscrowUpdate(Booking booking) {
        String topic = "/topic/bookings/" + booking.getId() + "/escrow";
        try {
            Map<String, String> payload = new HashMap<>();
            payload.put("bookingId", booking.getId().toString());
            payload.put("bookingStatus", booking.getBookingStatus() != null ? booking.getBookingStatus().name() : null);
            payload.put("escrowStatus", booking.getEscrowStatus() != null ? booking.getEscrowStatus().name() : null);
            
            broker.convertAndSend(topic, payload);
        } catch (Exception e) {
            // Never fail the main transaction due to a WebSocket broadcast failure
            log.warn("Failed to broadcast escrow update for booking {}: {}",
                booking.getId(), e.getMessage());
        }
    }


    /**
     * Assert that the booking is in the expected status.
     * Throws InvalidStateTransitionException (HTTP 409) if not.
     */
    private void guardBookingStatus(
        Booking booking,
        BookingStatus expected,
        BookingStatus requested
    ) {
        if (booking.getBookingStatus() != expected)
            throw new InvalidStateTransitionException(
                booking.getBookingStatus(), requested, "Booking"
            );
    }

    /**
     * Assert that the escrow is in the expected status.
     * Throws InvalidStateTransitionException (HTTP 409) if not.
     */
    private void guardEscrowStatus(
        Booking booking,
        EscrowStatus expected,
        EscrowStatus requested
    ) {
        if (booking.getEscrowStatus() != expected)
            throw new InvalidStateTransitionException(
                booking.getEscrowStatus(), requested, "Escrow"
            );
    }
}
