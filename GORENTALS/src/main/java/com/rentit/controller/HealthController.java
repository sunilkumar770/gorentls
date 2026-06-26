package com.rentit.controller;

import com.rentit.service.FinancialHealthService;
import lombok.RequiredArgsConstructor;
import org.springframework.http.HttpStatus;
import org.springframework.http.ResponseEntity;
import org.springframework.web.bind.annotation.GetMapping;
import org.springframework.web.bind.annotation.RestController;

import java.util.HashMap;
import java.util.Map;

@RestController
@RequiredArgsConstructor
public class HealthController {

    private final FinancialHealthService financialHealthService;

    @GetMapping("/api/health")
    public ResponseEntity<Map<String, Object>> health() {
        Map<String, Object> results = financialHealthService.performDeepHealthCheck();
        
        // Construct the strict structure requested in Phase 6
        Map<String, Object> simpleResponse = new HashMap<>();
        simpleResponse.put("status", results.get("status"));
        simpleResponse.put("database", results.get("database"));
        simpleResponse.put("storage", results.get("storage"));
        simpleResponse.put("payments", results.get("payments"));
        simpleResponse.put("realtime", results.get("realtime"));
        simpleResponse.put("version", results.get("version"));

        HttpStatus status = "healthy".equals(results.get("status")) ? HttpStatus.OK : HttpStatus.SERVICE_UNAVAILABLE;
        return new ResponseEntity<>(simpleResponse, status);
    }

    @GetMapping("/api/health/deep")
    public ResponseEntity<Map<String, Object>> deepHealth() {
        Map<String, Object> results = financialHealthService.performDeepHealthCheck();
        // Add JVM details, memory statistics for internal deep monitoring
        results.put("jvm_free_memory_bytes", Runtime.getRuntime().freeMemory());
        results.put("jvm_total_memory_bytes", Runtime.getRuntime().totalMemory());
        results.put("jvm_max_memory_bytes", Runtime.getRuntime().maxMemory());
        results.put("active_threads", Thread.activeCount());

        HttpStatus status = "healthy".equals(results.get("status")) ? HttpStatus.OK : HttpStatus.SERVICE_UNAVAILABLE;
        return new ResponseEntity<>(results, status);
    }
}
