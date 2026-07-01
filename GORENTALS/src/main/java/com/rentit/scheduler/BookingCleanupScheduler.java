package com.rentit.scheduler;

import com.rentit.model.Booking;
import com.rentit.model.enums.BookingStatus;
import com.rentit.repository.BookingRepository;
import com.rentit.service.BookingLifecycleManager;
import lombok.extern.slf4j.Slf4j;
import net.javacrumbs.shedlock.spring.annotation.SchedulerLock;
import org.springframework.scheduling.annotation.Scheduled;
import org.springframework.stereotype.Component;
import org.springframework.transaction.annotation.Transactional;

import java.time.LocalDateTime;
import java.util.List;

@Slf4j
@Component
public class BookingCleanupScheduler {

    private final BookingRepository bookingRepository;
    private final BookingLifecycleManager lifecycleManager;

    public BookingCleanupScheduler(BookingRepository bookingRepository,
                                   BookingLifecycleManager lifecycleManager) {
        this.bookingRepository = bookingRepository;
        this.lifecycleManager = lifecycleManager;
    }

    /**
     * Finds and cancels bookings stuck in PENDING_PAYMENT status for more than 15 minutes.
     * Runs every 60 seconds.
     */
    @Scheduled(fixedDelay = 60000, initialDelay = 10000)
    @SchedulerLock(name = "BookingCleanupScheduler_cleanupExpiredBookings",
                   lockAtLeastFor = "PT50S", lockAtMostFor = "PT50S")
    @Transactional
    public void cleanupExpiredBookings() {
        LocalDateTime cutoff = LocalDateTime.now().minusMinutes(15);
        log.debug("BookingCleanupScheduler: scanning for stuck PENDING_PAYMENT bookings created before {}", cutoff);

        List<Booking> expiredBookings = bookingRepository.findExpiredPendingPaymentBookings(cutoff);
        if (expiredBookings.isEmpty()) {
            return;
        }

        log.info("BookingCleanupScheduler: found {} expired PENDING_PAYMENT bookings to cancel", expiredBookings.size());

        for (Booking booking : expiredBookings) {
            try {
                bookingRepository.findByIdWithLock(booking.getId()).ifPresent(lockedBooking -> {
                    if (lockedBooking.getBookingStatus() == BookingStatus.PENDING_PAYMENT) {
                        lifecycleManager.transition(
                            lockedBooking, 
                            BookingStatus.CANCELLED, 
                            "Payment window expired (15 minutes checkout timeout)"
                        );
                    }
                });
            } catch (Exception e) {
                log.error("BookingCleanupScheduler: failed to transition expired booking {} to CANCELLED: {}", 
                    booking.getId(), e.getMessage(), e);
            }
        }
    }
}
