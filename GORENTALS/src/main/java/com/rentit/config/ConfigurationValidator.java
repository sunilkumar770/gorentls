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

    private static final List<String> REQUIRED_ENV_VARS = List.of(
            "DB_URL",
            "DB_USERNAME",
            "DB_PASSWORD",
            "JWT_SECRET",
            "RAZORPAY_KEY_ID",
            "RAZORPAY_KEY_SECRET",
            "RAZORPAY_WEBHOOK_SECRET",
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

    private final Environment env;

    public ConfigurationValidator(Environment environment) {
        this.env = environment;
    }

    @PostConstruct
    public void validateConfiguration() {
        List<String> missingVars = new ArrayList<>();

        for (String var : REQUIRED_ENV_VARS) {
            String value = env.getProperty(var);
            if (value == null || value.trim().isEmpty()) {
                missingVars.add(var);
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
        String razorpayKeyId = env.getProperty("RAZORPAY_KEY_ID");
        if (razorpayKeyId != null && !razorpayKeyId.equals("rzp_test_demo")) {
            if (!razorpayKeyId.startsWith("rzp_test_") && !razorpayKeyId.startsWith("rzp_live_")) {
                throw new IllegalStateException("❌ [GoRentals] RAZORPAY_KEY_ID must start with 'rzp_test_' or 'rzp_live_'");
            }
            if (razorpayKeyId.length() != 23) {
                throw new IllegalStateException("❌ [GoRentals] RAZORPAY_KEY_ID must be exactly 23 characters long. Detected: " + razorpayKeyId + " (Length: " + razorpayKeyId.length() + ")");
            }
        }

        String razorpayKeySecret = env.getProperty("RAZORPAY_KEY_SECRET");
        if (razorpayKeySecret != null && razorpayKeyId != null && !razorpayKeyId.equals("rzp_test_demo")) {
            if (razorpayKeySecret.length() != 24) {
                throw new IllegalStateException("❌ [GoRentals] RAZORPAY_KEY_SECRET must be exactly 24 characters long. Detected length: " + razorpayKeySecret.length());
            }
        }
    }
}
