package com.rentit.service;

import com.rentit.model.CancellationLog;
import com.rentit.repository.CancellationLogRepository;
import lombok.RequiredArgsConstructor;
import lombok.extern.slf4j.Slf4j;
import org.springframework.stereotype.Service;
import org.springframework.transaction.annotation.Transactional;

import java.math.BigDecimal;
import java.util.UUID;

@Slf4j
@Service
@RequiredArgsConstructor
public class CancellationLogService {

    private final CancellationLogRepository cancellationLogRepository;

    @Transactional
    public void logCancellation(UUID bookingId, UUID cancelledBy, String reason, BigDecimal penalty) {
        CancellationLog logEntry = CancellationLog.builder()
                .bookingId(bookingId)
                .cancelledBy(cancelledBy)
                .reason(reason)
                .penaltyAmount(penalty != null ? penalty : BigDecimal.ZERO)
                .build();
        
        cancellationLogRepository.save(logEntry);
        log.info("Cancellation logged: booking={} by={} reason={}", bookingId, cancelledBy, reason);
    }
}
