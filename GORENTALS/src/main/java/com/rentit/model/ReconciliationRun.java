package com.rentit.model;

import lombok.*;
import org.hibernate.annotations.CreationTimestamp;
import org.hibernate.annotations.UpdateTimestamp;

import jakarta.persistence.*;
import java.time.LocalDateTime;
import java.util.UUID;

@Getter
@Setter
@NoArgsConstructor
@AllArgsConstructor
@Builder
@Entity
@Table(name = "reconciliation_runs")
public class ReconciliationRun {

    @Id
    @GeneratedValue(strategy = GenerationType.UUID)
    @Column(updatable = false, nullable = false)
    private UUID id;

    @Column(name = "run_date", nullable = false)
    private LocalDateTime runDate;

    @Column(nullable = false, length = 20)
    private String status; // 'SUCCESS', 'FAILED', 'MISMATCH'

    @Column(name = "total_records_processed", nullable = false)
    private Integer totalRecordsProcessed;

    @Column(name = "total_mismatches", nullable = false)
    private Integer totalMismatches;

    @CreationTimestamp
    @Column(name = "created_at", nullable = false, updatable = false)
    private LocalDateTime createdAt;

    @UpdateTimestamp
    @Column(name = "updated_at", nullable = false)
    private LocalDateTime updatedAt;
}
