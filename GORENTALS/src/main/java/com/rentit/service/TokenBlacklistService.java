package com.rentit.service;

import com.rentit.model.TokenBlacklist;
import com.rentit.repository.TokenBlacklistRepository;
import lombok.RequiredArgsConstructor;
import org.springframework.scheduling.annotation.Scheduled;
import org.springframework.stereotype.Service;
import org.springframework.transaction.annotation.Transactional;

import java.time.Instant;
import java.util.Date;

@Service
@RequiredArgsConstructor
public class TokenBlacklistService {

    private final TokenBlacklistRepository tokenBlacklistRepository;

    @Transactional
    public void blacklist(String jti, String email, Date expiresAt) {
        if (jti == null || jti.isBlank()) return;
        TokenBlacklist tb = TokenBlacklist.builder()
                .jti(jti)
                .userEmail(email)
                .expiresAt(expiresAt.toInstant())
                .blacklistedAt(Instant.now())
                .build();
        tokenBlacklistRepository.save(tb);
    }

    public boolean isBlacklisted(String jti) {
        if (jti == null || jti.isBlank()) return false;
        return tokenBlacklistRepository.existsByJti(jti);
    }

    @Scheduled(cron = "0 0 3 * * *") // Runs daily at 3 AM to purge expired tokens
    @Transactional
    public void purgeExpired() {
        tokenBlacklistRepository.deleteByExpiresAtBefore(Instant.now());
    }
}
