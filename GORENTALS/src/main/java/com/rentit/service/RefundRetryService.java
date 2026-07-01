package com.rentit.service;

import com.rentit.model.RefundOutbox;
import com.rentit.repository.BookingRepository;
import com.rentit.repository.RefundOutboxRepository;
import lombok.RequiredArgsConstructor;
import lombok.extern.slf4j.Slf4j;
import org.springframework.scheduling.annotation.Scheduled;
import org.springframework.stereotype.Service;
import org.springframework.transaction.annotation.Transactional;
import net.javacrumbs.shedlock.spring.annotation.SchedulerLock;

import java.time.LocalDateTime;
import java.util.List;

@Slf4j
@Service
@RequiredArgsConstructor
public class RefundRetryService {

    private final RefundOutboxRepository refundOutboxRepository;
    private final BookingRepository bookingRepository;
    private final RazorpayIntegrationService razorpayService;
    private final BookingEscrowService escrowService;
    private final BookingService bookingService;

    @org.springframework.context.annotation.Lazy
    @org.springframework.beans.factory.annotation.Autowired
    private RefundRetryService self;

    @Scheduled(fixedDelay = 60000) // Every 60 seconds
    @SchedulerLock(name = "RefundRetryService_retryFailedRefunds", lockAtLeastFor = "PT50S", lockAtMostFor = "PT50S")
    public void retryFailedRefunds() {
        List<RefundOutbox> pendingRefunds = self.fetchAndLockPendingRefunds();
        
        if (pendingRefunds.isEmpty()) return;

        log.info("Found {} pending refunds for retry", pendingRefunds.size());

        for (RefundOutbox refund : pendingRefunds) {
            try {
                // Outside transaction: HTTP call to Razorpay
                String razorpayRefundId = razorpayService.createRefund(
                        refund.getPaymentId(),
                        refund.getAmount(),
                        refund.getReason(),
                        refund.getBookingId()
                );

                self.commitSuccess(refund.getId(), razorpayRefundId);

            } catch (Exception e) {
                self.commitFailure(refund.getId(), e.getMessage());
            }
        }
    }

    @Transactional
    public List<RefundOutbox> fetchAndLockPendingRefunds() {
        List<RefundOutbox> pending = refundOutboxRepository.findByStatusAndNextRetryAtBefore(
                "PENDING", LocalDateTime.now());
        for (RefundOutbox r : pending) {
            r.setStatus("RETRYING");
            refundOutboxRepository.save(r);
        }
        return pending;
    }

    @Transactional
    public void commitSuccess(java.util.UUID outboxId, String razorpayRefundId) {
        RefundOutbox refund = refundOutboxRepository.findById(outboxId).orElse(null);
        if (refund == null) return;

        bookingRepository.findById(refund.getBookingId()).ifPresent(booking -> {
            escrowService.cancelAndRefund(
                booking, 
                refund.getAmount(), 
                "Automated retry: " + refund.getReason(), 
                razorpayRefundId
            );
        });

        refund.setStatus("COMPLETED");
        refund.setUpdatedAt(LocalDateTime.now());
        refundOutboxRepository.save(refund);
        
        log.info("Successfully retried refund for booking: {}. Refund ID: {}", 
            refund.getBookingId(), razorpayRefundId);
    }

    @Transactional
    public void commitFailure(java.util.UUID outboxId, String errorMessage) {
        RefundOutbox refund = refundOutboxRepository.findById(outboxId).orElse(null);
        if (refund == null) return;

        int nextRetryCount = refund.getRetryCount() + 1;
        refund.setRetryCount(nextRetryCount);
        refund.setLastError(errorMessage);
        refund.setUpdatedAt(LocalDateTime.now());
        
        if (nextRetryCount > 5) {
            refund.setStatus("FAILED");
            log.error("Refund permanently failed for booking {}: {}", refund.getBookingId(), errorMessage);
        } else {
            // Exponential backoff: 2^retryCount minutes
            refund.setStatus("PENDING");
            refund.setNextRetryAt(LocalDateTime.now().plusMinutes((long) Math.pow(2, nextRetryCount)));
            log.warn("Refund retry {} failed for booking {}. Next retry at {}", 
                nextRetryCount, refund.getBookingId(), refund.getNextRetryAt());
        }
        refundOutboxRepository.save(refund);
    }
}
