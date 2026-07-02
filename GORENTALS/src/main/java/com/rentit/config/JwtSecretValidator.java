package com.rentit.config;

import jakarta.annotation.PostConstruct;
import org.springframework.beans.factory.annotation.Value;
import org.springframework.stereotype.Component;

@Component
public class JwtSecretValidator {

    @Value("${jwt.secret:}")
    private String jwtSecret;

    @PostConstruct
    public void validate() {
        if (jwtSecret == null || jwtSecret.isBlank()) {
            throw new IllegalStateException(
                "[SECURITY] JWT_SECRET environment variable is not set. " +
                "Application startup aborted to prevent token forgery risk."
            );
        }
        if (jwtSecret.length() < 32) {
            throw new IllegalStateException(
                "[SECURITY] JWT_SECRET must be at least 32 characters long. " +
                "Current length: " + jwtSecret.length()
            );
        }
    }
}
