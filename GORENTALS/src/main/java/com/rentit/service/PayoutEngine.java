package com.rentit.service;

import com.rentit.model.Booking;
import com.rentit.model.Payout;
import com.rentit.repository.BookingRepository;
import com.rentit.repository.PayoutRepository;
import io.micrometer.core.instrument.Counter;
import io.micrometer.core.instrument.MeterRegistry;
import net.javacrumbs.shedlock.spring.annotation.SchedulerLock;
import org.slf4j.Logger;
import org.slf4j.LoggerFactory;
import org.springframework.scheduling.annotation.Scheduled;
import org.springframework.stereotype.Component;

import java.math.BigDecimal;
import java.math.RoundingMode;
import java.time.Instant;
import java.util.List;
import java.util.UUID;

/**
 * Scheduled payout execution engine.
 *
 * Two scheduled jobs:
 *
 *  1. processExpiredDisputeWindows()  — every 15 minutes
 *     Finds bookings in RETURNED status whose dispute window has expired,
 *     posts the ledger split, creates a Payout record at T+2, and marks
 *     booking COMPLETED + READY_FOR_PAYOUT.
 *
 *  2. executePendingPayouts()  — every 15 minutes (offset by 5 min)
 *     Finds Payout records in PENDING status that have passed scheduledAt,
 *     calls RazorpayX to initiate the transfer, and marks payout INITIATED.
 */
@Component
public class PayoutEngine {

    private static final Logger log = LoggerFactory.getLogger(PayoutEngine.class);


    private final BookingRepository            bookingRepo;
    private final PayoutRepository             payoutRepo;
    private final PayoutTaskService            payoutTaskService;
    private final Counter payoutsInitiatedCounter;
    private final Counter payoutsFailedCounter;
    private final Counter payoutsSucceededCounter;

    public PayoutEngine(
        BookingRepository            bookingRepo,
        PayoutRepository             payoutRepo,
        PayoutTaskService            payoutTaskService,
        MeterRegistry                meterRegistry
    ) {
        this.bookingRepo      = bookingRepo;
        this.payoutRepo       = payoutRepo;
        this.payoutTaskService = payoutTaskService;

        this.payoutsInitiatedCounter = Counter.builder("payouts.initiated")
            .register(meterRegistry);
        this.payoutsFailedCounter = Counter.builder("payouts.failed")
            .register(meterRegistry);
        this.payoutsSucceededCounter = Counter.builder("payouts.succeeded")
            .register(meterRegistry);
    }

    // ── Job 1: Expire dispute windows and schedule payouts ────────────────────

    @Scheduled(fixedDelay = 15 * 60 * 1000, initialDelay = 60 * 1000)
    @SchedulerLock(name = "PayoutEngine_processExpiredDisputeWindows",
                   lockAtLeastFor = "PT14M", lockAtMostFor = "PT14M")
    public void processExpiredDisputeWindows() {
        Instant now = Instant.now();
        log.info("PayoutEngine: scanning for expired dispute windows at {}", now);

        List<Booking> readyBookings = bookingRepo
            .findByBookingStatusAndDisputeWindowEndsAtBefore(com.rentit.model.enums.BookingStatus.RETURNED, now);

        log.info("PayoutEngine: found {} bookings ready for payout", readyBookings.size());

        for (Booking booking : readyBookings) {
            try {
                BigDecimal annualRunning = ownerYtdPayouts(booking.getListing().getOwner().getId());
                payoutTaskService.processOneBookingForPayout(booking, annualRunning);
                payoutsInitiatedCounter.increment();
            } catch (Exception e) {
                log.error("PayoutEngine: error processing booking={} error={}",
                    booking.getId(), e.getMessage(), e);
            }
        }
    }

    // ── Job 2: Execute pending payouts via RazorpayX ──────────────────────────

    @Scheduled(fixedDelay = 15 * 60 * 1000, initialDelay = 5 * 60 * 1000)
    @SchedulerLock(name = "PayoutEngine_executePendingPayouts",
                   lockAtLeastFor = "PT14M", lockAtMostFor = "PT14M")
    public void executePendingPayouts() {
        Instant now = Instant.now();
        log.info("PayoutEngine: executing due payouts at {}", now);

        // 1. Process never-attempted payouts (PENDING)
        List<Payout> duePending = payoutRepo.findDueForExecution(now);
        log.info("PayoutEngine: {} payouts due for first-time execution", duePending.size());
        processPayoutBatch(duePending);

        // 2. Process failed payouts eligible for retry (FAILED + nextRetryAt <= now)
        List<Payout> failedForRetry = payoutRepo.findFailedForRetry(now);
        log.info("PayoutEngine: {} failed payouts due for retry", failedForRetry.size());
        processPayoutBatch(failedForRetry);
    }

    private void processPayoutBatch(List<Payout> batch) {
        for (Payout payout : batch) {
            try {
                payoutTaskService.executeOnePayout(payout);
                payoutsSucceededCounter.increment();
            } catch (Exception e) {
                payoutsFailedCounter.increment();
                log.error("PayoutEngine: execution failed for payoutId={} (retryCount={}) error={}",
                    payout.getId(), payout.getRetryCount(), e.getMessage());
            }
        }
    }

    // ── Helpers ───────────────────────────────────────────────────────────────

    private BigDecimal ownerYtdPayouts(UUID ownerId) {
        Instant financialYearStart = currentFinancialYearStart();
        try {
            return payoutRepo.sumSuccessfulPayoutsForOwnerInYear(ownerId, financialYearStart)
                             .setScale(2, RoundingMode.HALF_UP);
        } catch (Exception e) {
            log.warn("Could not compute YTD payouts for owner={}, defaulting to 0: {}",
                ownerId, e.getMessage());
            return BigDecimal.ZERO;
        }
    }

    // ── Job 3: Recover stuck PROCESSING payouts ──────────────────────────────

    @Scheduled(fixedDelay = 60 * 60 * 1000, initialDelay = 10 * 60 * 1000) // Every 1 hour
    @SchedulerLock(name = "PayoutEngine_recoverStuckPayouts",
                   lockAtLeastFor = "PT55M", lockAtMostFor = "PT55M")
    public void recoverStuckPayouts() {
        Instant threshold = Instant.now().minusSeconds(7200L); // 2 hours
        log.info("PayoutEngine: scanning for stuck PROCESSING payouts updated before {}", threshold);

        List<Payout> stuckPayouts = payoutRepo.findStuckProcessingPayouts(threshold);
        log.info("PayoutEngine: found {} stuck PROCESSING payouts", stuckPayouts.size());

        for (Payout payout : stuckPayouts) {
            try {
                payoutTaskService.recoverStuckPayout(payout.getId());
            } catch (Exception e) {
                log.error("PayoutEngine: error recovering stuck payoutId={} error={}",
                    payout.getId(), e.getMessage(), e);
            }
        }
    }

    private Instant currentFinancialYearStart() {
        java.time.ZonedDateTime now = java.time.ZonedDateTime.now(
            java.time.ZoneId.of("Asia/Kolkata")
        );
        int year = now.getMonthValue() >= 4 ? now.getYear() : now.getYear() - 1;
        return java.time.LocalDate.of(year, 4, 1)
            .atStartOfDay(java.time.ZoneId.of("Asia/Kolkata"))
            .toInstant();
    }
}
