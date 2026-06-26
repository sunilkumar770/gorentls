package com.rentit.controller;

import com.rentit.model.ReconciliationResult;
import com.rentit.model.ReconciliationRun;
import com.rentit.repository.ReconciliationResultRepository;
import com.rentit.repository.ReconciliationRunRepository;
import com.rentit.service.FinancialReconciliationService;
import com.rentit.service.AuditService;
import org.springframework.beans.factory.annotation.Autowired;
import org.springframework.http.ResponseEntity;
import org.springframework.security.access.prepost.PreAuthorize;
import org.springframework.security.core.Authentication;
import org.springframework.web.bind.annotation.*;

import java.time.LocalDateTime;
import java.util.List;
import java.util.Map;
import java.util.UUID;

@RestController
@RequestMapping("/api/admin/reconciliation")
@PreAuthorize("hasRole('ADMIN')")
public class AdminReconciliationController {

    @Autowired
    private FinancialReconciliationService reconciliationService;

    @Autowired
    private ReconciliationRunRepository runRepository;

    @Autowired
    private ReconciliationResultRepository resultRepository;

    @Autowired
    private AuditService auditService;

    @GetMapping("/runs")
    public ResponseEntity<List<ReconciliationRun>> getRuns() {
        return ResponseEntity.ok(runRepository.findAll());
    }

    @PostMapping("/trigger")
    public ResponseEntity<ReconciliationRun> triggerRun(Authentication auth) {
        String adminName = auth != null ? auth.getName() : "anonymousAdmin";
        ReconciliationRun run = reconciliationService.reconcileGateway();
        auditService.audit("TRIGGER_RECONCILIATION", "RECONCILIATION_RUN", run.getId(), "Admin " + adminName + " triggered reconciliation run " + run.getId());
        return ResponseEntity.ok(run);
    }

    @GetMapping("/results")
    public ResponseEntity<List<ReconciliationResult>> getResults(@RequestParam(required = false) UUID runId) {
        if (runId != null) {
            return ResponseEntity.ok(resultRepository.findByRunId(runId));
        }
        return ResponseEntity.ok(resultRepository.findAll());
    }

    @PatchMapping("/results/{id}/resolve")
    public ResponseEntity<ReconciliationResult> resolveResult(
            @PathVariable UUID id,
            @RequestBody Map<String, String> body,
            Authentication auth) {
        String adminName = auth != null ? auth.getName() : "anonymousAdmin";
        String notes = body != null ? body.get("notes") : "";

        ReconciliationResult result = resultRepository.findById(id)
                .orElseThrow(() -> new IllegalArgumentException("Reconciliation result not found"));

        result.setResolved(true);
        result.setResolvedAt(LocalDateTime.now());
        result.setNotes(notes);
        result = resultRepository.save(result);

        auditService.audit("RESOLVE_RECONCILIATION_RESULT", "RECONCILIATION_RESULT", result.getId(),
                "Admin " + adminName + " resolved mismatch for " + result.getEntityType() + " external ID " + result.getExternalId() + ". Notes: " + notes);

        return ResponseEntity.ok(result);
    }
}
