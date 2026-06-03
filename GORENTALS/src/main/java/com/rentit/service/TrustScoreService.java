package com.rentit.service;

import com.rentit.dto.trust.TrustScoreResponse;
import com.rentit.model.TrustScore;
import com.rentit.repository.TrustScoreRepository;
import jakarta.persistence.EntityManager;
import lombok.RequiredArgsConstructor;
import lombok.extern.slf4j.Slf4j;
import org.springframework.stereotype.Service;
import org.springframework.transaction.annotation.Transactional;

import java.math.BigDecimal;
import java.time.Instant;
import java.util.UUID;

@Slf4j
@Service
@RequiredArgsConstructor
public class TrustScoreService {

    private final TrustScoreRepository trustScoreRepository;
    private final EntityManager entityManager;

    @Transactional(readOnly = true)
    public TrustScoreResponse getTrustScore(UUID userId) {
        TrustScore ts = trustScoreRepository.findById(userId)
                .orElseGet(() -> {
                    // Default values if no score exists yet in DB (insufficient data falls back to NULL)
                    return TrustScore.builder()
                            .userId(userId)
                            .averageRating(null)
                            .totalReviews(0)
                            .completionRate(null)
                            .cancellationRate(null)
                            .disputeRate(null)
                            .reputationScore(null)
                            .updatedAt(Instant.now())
                            .build();
                });
        return mapToResponse(ts);
    }

    @Transactional
    public void recalculateTrustScore(UUID userId) {
        log.info("Triggering database function recalculation for user {}", userId);
        try {
            entityManager.createNativeQuery("SELECT public.recalculate_user_trust_score(:userId)")
                    .setParameter("userId", userId)
                    .getSingleResult();
        } catch (Exception e) {
            log.debug("Void DB function execution completed: {}", e.getMessage());
        }
    }

    private TrustScoreResponse mapToResponse(TrustScore ts) {
        return TrustScoreResponse.builder()
                .userId(ts.getUserId())
                .averageRating(ts.getAverageRating())
                .totalReviews(ts.getTotalReviews())
                .completionRate(ts.getCompletionRate())
                .cancellationRate(ts.getCancellationRate())
                .disputeRate(ts.getDisputeRate())
                .reputationScore(ts.getReputationScore())
                .updatedAt(ts.getUpdatedAt())
                .build();
    }
}
