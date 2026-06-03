package com.rentit.controller;

import com.rentit.dto.trust.TrustScoreResponse;
import com.rentit.service.TrustScoreService;
import lombok.RequiredArgsConstructor;
import org.springframework.http.ResponseEntity;
import org.springframework.web.bind.annotation.*;

import java.util.UUID;

@RestController
@RequestMapping("/api/owner/reputation")
@RequiredArgsConstructor
public class TrustScoreController {

    private final TrustScoreService trustScoreService;

    @GetMapping("/{ownerId}")
    public ResponseEntity<TrustScoreResponse> getOwnerReputation(@PathVariable UUID ownerId) {
        return ResponseEntity.ok(trustScoreService.getTrustScore(ownerId));
    }
}
