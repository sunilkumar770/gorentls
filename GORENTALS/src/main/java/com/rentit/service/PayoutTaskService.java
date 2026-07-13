package com.rentit.service;

import com.rentit.model.Booking;
import com.rentit.model.OwnerPayoutAccount;
import com.rentit.model.Payout;
import com.rentit.model.enums.EscrowStatus;
import com.rentit.model.enums.PayoutOnboardingStatus;
import com.rentit.model.enums.PayoutStatus;
import com.rentit.pricing.PricingCalculator;
import com.rentit.repository.OwnerPayoutAccountRepository;
import com.rentit.repository.PayoutRepository;
import lombok.RequiredArgsConstructor;
import lombok.extern.slf4j.Slf4j;
import org.springframework.stereotype.Service;
import org.springframework.transaction.annotation.Transactional;

import java.math.BigDecimal;
import java.math.RoundingMode;
import java.util.Optional;
import java.util.UUID;

/**
 * Atomic transactional units for the PayoutEngine.
 * By moving these to a separate service, we ensure Spring's @Transactional 
 * proxy is active even when called from a loop in PayoutEngine.
 */
@Slf4j
@Service
@RequiredArgsConstructor
public class PayoutTaskService {

    private final PayoutRepository             payoutRepo;
    private final OwnerPayoutAccountRepository ownerAccountRepo;
    private final BookingEscrowService         escrowService;
    private final RazorpayIntegrationService   razorpay;
    private final LedgerService                ledger;

    @org.springframework.beans.factory.annotation.Value("${app.enable-payouts:false}")
    private boolean enablePayouts;

    @Transactional
    public void processOneBookingForPayout(Booking booking, BigDecimal ownerAnnualRunning) {
        if (booking.getEscrowStatus() == EscrowStatus.READY_FOR_PAYOUT
            || booking.getEscrowStatus() == EscrowStatus.PAID_OUT) {
            log.debug("[Task] booking={} already processed, skipping", booking.getId());
            return;
        }

        if (payoutRepo.existsByBookingId(booking.getId())) {
            log.debug("[Task] payout record already exists for booking={}", booking.getId());
            return;
        }

        UUID ownerId = booking.getListing().getOwner().getId();
        Optional<OwnerPayoutAccount> accountOpt = ownerAccountRepo
            .findByOwnerIdAndStatus(ownerId, PayoutOnboardingStatus.VERIFIED);

        if (accountOpt.isEmpty()) {
            log.warn("[Task] owner={} has no verified payout account — holding booking={}",
                ownerId, booking.getId());
            return;
        }

        OwnerPayoutAccount account = accountOpt.get();
        escrowService.scheduleForPayout(booking, ownerAnnualRunning);

        BigDecimal ownerEscrowBalance = ledger.netBalance(
            booking.getId(),
            com.rentit.model.enums.LedgerAccount.OWNER_ESCROW
        );

        if (ownerEscrowBalance.compareTo(BigDecimal.ZERO) <= 0) {
            log.warn("[Task] owner escrow balance is zero for booking={}, no payout created",
                booking.getId());
            return;
        }

        BigDecimal grossAmount = booking.getAdvanceAmount()
            .add(booking.getRemainingAmount())
            .subtract(booking.getPlatformFee())
            .subtract(booking.getGstAmount())
            .setScale(2, RoundingMode.HALF_UP);

        BigDecimal tdsAmount  = PricingCalculator.tds(grossAmount, ownerAnnualRunning);
        BigDecimal netAmount  = ownerEscrowBalance;

        Payout payout = new Payout(
            booking.getId(),
            ownerId,
            grossAmount,
            tdsAmount,
            netAmount,
            account.getFundAccountId()
        );
        payoutRepo.save(payout);

        log.info("[Task] Payout scheduled: payoutId={} bookingId={} net=₹{}",
            payout.getId(), booking.getId(), netAmount);
    }

    @org.springframework.context.annotation.Lazy
    @org.springframework.beans.factory.annotation.Autowired
    private PayoutTaskService self;

    // NO @Transactional here: each step runs in its own transactional unit
    public void executeOnePayout(Payout payout) {
        if (!enablePayouts) {
            log.warn("[Task] Payout execution is disabled by configuration (ENABLE_PAYOUTS=false). Skipping payoutId={}", payout.getId());
            return;
        }
        Payout locked = self.startPayoutProcessing(payout.getId());
        if (locked == null) {
            return; // already processed or failed onboarding verification
        }

        OwnerPayoutAccount account = ownerAccountRepo
            .findByFundAccountId(locked.getFundAccountId())
            .orElseThrow(() -> new IllegalStateException(
                "Fund account not found for payout: " + locked.getId()));

        boolean isUpi = "UPI".equalsIgnoreCase(account.getAccountType());
        String narration = "GoRentals " + locked.getBookingId().toString().substring(0, 8);

        try {
            // RazorpayX call is executed outside active DB transaction boundaries
            String rpPayoutId = razorpay.initiatePayout(
                locked.getFundAccountId(),
                locked.getNetAmount(),
                locked.getId().toString(),
                narration,
                isUpi
            );

            self.completePayoutSuccess(locked.getId(), rpPayoutId);

        } catch (Exception e) {
            self.completePayoutFailure(locked.getId(), e.getMessage());
            log.error("[Task] payout FAILED payoutId={} error={}", locked.getId(), e.getMessage());
        }
    }

    @Transactional
    public Payout startPayoutProcessing(UUID payoutId) {
        Payout payout = payoutRepo.findByIdWithLock(payoutId)
            .orElseThrow(() -> new IllegalStateException("Payout not found: " + payoutId));

        if (payout.getStatus() == PayoutStatus.PROCESSING
            || payout.getStatus() == PayoutStatus.INITIATED
            || payout.getStatus() == PayoutStatus.SUCCESS) {
            return null;
        }

        if (payout.getStatus() == PayoutStatus.ON_HOLD) {
            return null;
        }

        OwnerPayoutAccount account = ownerAccountRepo
            .findByFundAccountId(payout.getFundAccountId())
            .orElseThrow(() -> new IllegalStateException(
                "Fund account not found for payout: " + payout.getId()));

        if (!account.isVerified()) {
            payout.markFailed("Owner payout account is no longer verified: " + account.getStatus());
            payoutRepo.save(payout);
            return null;
        }

        payout.setStatus(PayoutStatus.PROCESSING);
        return payoutRepo.save(payout);
    }

    @Transactional
    public void completePayoutSuccess(UUID payoutId, String rpPayoutId) {
        Payout payout = payoutRepo.findById(payoutId)
            .orElseThrow(() -> new IllegalStateException("Payout not found: " + payoutId));

        payout.markInitiated(rpPayoutId);
        payoutRepo.save(payout);

        ledger.postPayoutTransfer(payout.getBookingId(), payout.getNetAmount(), rpPayoutId);
    }

    @Transactional
    public void completePayoutFailure(UUID payoutId, String error) {
        Payout payout = payoutRepo.findById(payoutId)
            .orElseThrow(() -> new IllegalStateException("Payout not found: " + payoutId));

        payout.markFailed(truncate(error, 255));
        payoutRepo.save(payout);
    }

    @Transactional
    public void recoverStuckPayout(UUID payoutId) {
        Payout payout = payoutRepo.findByIdWithLock(payoutId)
            .orElseThrow(() -> new IllegalStateException("Payout not found: " + payoutId));
        if (payout.getStatus() == PayoutStatus.PROCESSING) {
            log.warn("[Task] Recovering stuck PROCESSING payoutId={} by marking it FAILED", payoutId);
            payout.markFailed("Stuck in PROCESSING state for over 2 hours");
            payoutRepo.save(payout);
        }
    }

    private String truncate(String s, int maxLen) {
        if (s == null) return "Unknown error";
        return s.length() > maxLen ? s.substring(0, maxLen) : s;
    }
}
