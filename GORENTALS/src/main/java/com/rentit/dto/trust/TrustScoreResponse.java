package com.rentit.dto.trust;

import lombok.Builder;
import lombok.Data;

import java.math.BigDecimal;
import java.time.Instant;
import java.util.UUID;

@Data
@Builder
public class TrustScoreResponse {
    private UUID userId;
    private BigDecimal averageRating;
    private Integer totalReviews;
    private BigDecimal completionRate;
    private BigDecimal cancellationRate;
    private BigDecimal disputeRate;
    private BigDecimal reputationScore;
    private Instant updatedAt;
}
