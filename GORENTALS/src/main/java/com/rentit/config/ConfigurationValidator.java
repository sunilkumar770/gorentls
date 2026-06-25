package com.rentit.config;

import jakarta.annotation.PostConstruct;
import org.springframework.context.annotation.Profile;
import org.springframework.core.env.Environment;
import org.springframework.stereotype.Component;

import java.util.ArrayList;
import java.util.List;

/**
 * Validates required environment variables on application startup.
 * Fails fast with clear error message if any required config is missing.
 */
@Component
@Profile("!test")
public class ConfigurationValidator {

    private final Environment env;

    public ConfigurationValidator(Environment environment) {
        this.env = environment;
    }

    @PostConstruct
    public void validateConfiguration() {
        List<String> missingVars = new ArrayList<>();

        // Check database configuration
        String dbUrl = env.getProperty("DB_URL");
        if (dbUrl == null || dbUrl.trim().isEmpty()) {
            dbUrl = env.getProperty("spring.datasource.url");
        }
        if (dbUrl == null || dbUrl.trim().isEmpty()) {
            missingVars.add("DB_URL / SPRING_DATASOURCE_URL");
        }

        String dbUser = env.getProperty("DB_USERNAME");
        if (dbUser == null || dbUser.trim().isEmpty()) {
            dbUser = env.getProperty("spring.datasource.username");
        }
        if (dbUser == null || dbUser.trim().isEmpty()) {
            missingVars.add("DB_USERNAME / SPRING_DATASOURCE_USERNAME");
        }

        String dbPass = env.getProperty("DB_PASSWORD");
        if (dbPass == null || dbPass.trim().isEmpty()) {
            dbPass = env.getProperty("spring.datasource.password");
        }
        if (dbPass == null || dbPass.trim().isEmpty()) {
            missingVars.add("DB_PASSWORD / SPRING_DATASOURCE_PASSWORD");
        }

        // Check JWT secret
        String jwtSecret = env.getProperty("JWT_SECRET");
        if (jwtSecret == null || jwtSecret.trim().isEmpty()) {
            missingVars.add("JWT_SECRET");
        }

        // Check Razorpay keys
        String razorpayKeyId = env.getProperty("RAZORPAY_KEY_ID");
        if (razorpayKeyId == null || razorpayKeyId.trim().isEmpty()) {
            missingVars.add("RAZORPAY_KEY_ID");
        }
        String razorpayKeySecret = env.getProperty("RAZORPAY_KEY_SECRET");
        if (razorpayKeySecret == null || razorpayKeySecret.trim().isEmpty()) {
            missingVars.add("RAZORPAY_KEY_SECRET");
        }
        String razorpayWebhookSecret = env.getProperty("RAZORPAY_WEBHOOK_SECRET");
        if (razorpayWebhookSecret == null || razorpayWebhookSecret.trim().isEmpty()) {
            missingVars.add("RAZORPAY_WEBHOOK_SECRET");
        }

        // For other integrations (Mail, Cloudinary, URLs), log warnings instead of failing startup
        List<String> warningVars = new ArrayList<>();
        List<String> optionalVars = List.of(
                "FRONTEND_URL",
                "APP_SERVER_URL",
                "MAIL_HOST",
                "MAIL_PORT",
                "MAIL_USERNAME",
                "MAIL_PASSWORD",
                "CLOUDINARY_CLOUD_NAME",
                "CLOUDINARY_API_KEY",
                "CLOUDINARY_API_SECRET"
        );
        for (String var : optionalVars) {
            String value = env.getProperty(var);
            if (value == null || value.trim().isEmpty()) {
                warningVars.add(var);
            }
        }

        if (!warningVars.isEmpty()) {
            System.out.println("⚠️ [GoRentals] Warnings - Missing optional environment variables (integrations may fail):");
            for (String var : warningVars) {
                System.out.println(" • " + var);
            }
        }

        if (!missingVars.isEmpty()) {
            throw new IllegalStateException(
                    "\n\n❌ [GoRentals] Missing required environment variables:\n" +
                    String.join("\n", missingVars.stream().map(v -> " • " + v).toList()) +
                    "\n\nPlease set these environment variables before starting the application.\n" +
                    "Reference: GORENTALS/.env.example\n"
            );
        }

        // Hardening: Verify Razorpay key formats to prevent truncated keys from silent failures
        if (razorpayKeyId != null && !razorpayKeyId.equals("rzp_test_demo")) {
            if (!razorpayKeyId.startsWith("rzp_test_") && !razorpayKeyId.startsWith("rzp_live_")) {
                throw new IllegalStateException("❌ [GoRentals] RAZORPAY_KEY_ID must start with 'rzp_test_' or 'rzp_live_'");
            }
            if (razorpayKeyId.length() != 23) {
                throw new IllegalStateException("❌ [GoRentals] RAZORPAY_KEY_ID must be exactly 23 characters long. Detected: " + razorpayKeyId + " (Length: " + razorpayKeyId.length() + ")");
            }
        }

        if (razorpayKeySecret != null && razorpayKeyId != null && !razorpayKeyId.equals("rzp_test_demo")) {
            if (razorpayKeySecret.length() != 24) {
                throw new IllegalStateException("❌ [GoRentals] RAZORPAY_KEY_SECRET must be exactly 24 characters long. Detected length: " + razorpayKeySecret.length());
            }
        }
    }
}
