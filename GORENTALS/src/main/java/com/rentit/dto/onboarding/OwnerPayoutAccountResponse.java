package com.rentit.dto.onboarding;

import com.rentit.model.OwnerPayoutAccount;
import com.rentit.model.enums.PayoutOnboardingStatus;
import lombok.AllArgsConstructor;
import lombok.Builder;
import lombok.Data;
import lombok.NoArgsConstructor;

import java.time.Instant;
import java.util.UUID;

/**
 * Masked DTO for owner payout account details.
 * Exposes only safe fields (masked identifier, status, timestamps)
 * and strictly prevents leaking raw plaintext bank account numbers, IFSC, or internal IDs.
 */
@Data
@Builder
@NoArgsConstructor
@AllArgsConstructor
public class OwnerPayoutAccountResponse {

    private UUID id;
    private UUID ownerId;
    private String accountType;
    private String maskedIdentifier;
    private PayoutOnboardingStatus status;
    private String verificationRef;
    private Instant verifiedAt;
    private Instant createdAt;
    private Instant updatedAt;

    public static OwnerPayoutAccountResponse from(OwnerPayoutAccount account) {
        if (account == null) return null;
        return OwnerPayoutAccountResponse.builder()
            .id(account.getId())
            .ownerId(account.getOwnerId())
            .accountType(account.getAccountType())
            .maskedIdentifier(account.maskedIdentifier())
            .status(account.getStatus())
            .verificationRef(account.getVerificationRef())
            .verifiedAt(account.getVerifiedAt())
            .createdAt(account.getCreatedAt())
            .updatedAt(account.getUpdatedAt())
            .build();
    }
}
