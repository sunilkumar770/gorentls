package com.rentit.repository;

import com.rentit.model.CancellationLog;
import org.springframework.data.jpa.repository.JpaRepository;
import org.springframework.stereotype.Repository;

import java.util.UUID;

@Repository
public interface CancellationLogRepository extends JpaRepository<CancellationLog, UUID> {
}
