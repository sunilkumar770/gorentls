package com.rentit.repository;

import com.rentit.model.FinancialIncidentLog;
import org.springframework.data.domain.Page;
import org.springframework.data.domain.Pageable;
import org.springframework.data.jpa.repository.JpaRepository;
import org.springframework.stereotype.Repository;

import java.util.List;
import java.util.UUID;

@Repository
public interface FinancialIncidentLogRepository extends JpaRepository<FinancialIncidentLog, UUID> {

    List<FinancialIncidentLog> findByResolvedFalseOrderByCreatedAtDesc();

    Page<FinancialIncidentLog> findByCategoryOrderByCreatedAtDesc(String category, Pageable pageable);

    Page<FinancialIncidentLog> findBySeverityOrderByCreatedAtDesc(String severity, Pageable pageable);
}
