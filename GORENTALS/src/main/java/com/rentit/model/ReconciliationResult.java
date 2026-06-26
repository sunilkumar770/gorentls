package com.rentit.model;

import lombok.*;
import org.hibernate.annotations.CreationTimestamp;

import jakarta.persistence.*;
import java.math.BigDecimal;
import java.time.LocalDateTime;
import java.util.UUID;

@Getter
@Setter
@NoArgsConstructor
@AllArgsConstructor
@Builder
@Entity
@Table(name = "reconciliation_results")
public class ReconciliationResult {

    @Id
    @GeneratedValue(strategy = GenerationType.UUID)
    @Column(updatable = false, nullable = false)
    private UUID id;

    @ManyToOne(fetch = FetchType.LAZY)
    @JoinColumn(name = "run_id", nullable = false)
    private ReconciliationRun run;

    @Column(name = "entity_type", nullable = false, length = 20)
    private String entityType; // 'PAYMENT', 'PAYOUT', 'REFUND'

    @Column(name = "external_id", length = 100)
    private String externalId;

    @Column(name = "internal_id")
    private UUID internalId;

    @Column(name = "discrepancy_type", nullable = false, length = 50)
    private String discrepancyType; // 'MISSING_IN_DB', 'MISSING_IN_GATEWAY', 'AMOUNT_MISMATCH', 'STATUS_MISMATCH'

    @Column(name = "external_amount", precision = 12, scale = 2)
    private BigDecimal externalAmount;

    @Column(name = "internal_amount", precision = 12, scale = 2)
    private BigDecimal internalAmount;

    @Column(name = "external_status", length = 50)
    private String externalStatus;

    @Column(name = "internal_status", length = 50)
    private String internalStatus;

    @Builder.Default
    @Column(nullable = false)
    private Boolean resolved = false;

    @Column(name = "resolved_at")
    private LocalDateTime resolvedAt;

    @Column(columnDefinition = "text")
    private String notes;

    @CreationTimestamp
    @Column(name = "created_at", nullable = false, updatable = false)
    private LocalDateTime createdAt;
}
