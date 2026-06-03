package com.rentit.dto.trust;

import jakarta.validation.constraints.NotNull;
import lombok.Data;

@Data
public class ModerateReviewRequest {
    @NotNull(message = "moderationStatus is required")
    private String moderationStatus; // APPROVED, PENDING_REVIEW, HIDDEN, ARCHIVED
}
