package com.rentit;

import com.rentit.config.CorsConfig;
import com.rentit.config.PaymentRateLimitFilter;
import com.rentit.dto.ResetPasswordRequest;
import com.rentit.dto.onboarding.OwnerPayoutAccountResponse;
import com.rentit.exception.BusinessException;
import com.rentit.exception.GlobalExceptionHandler;
import com.rentit.model.OwnerPayoutAccount;
import com.rentit.model.User;
import com.rentit.model.enums.BookingStatus;
import com.rentit.model.enums.PayoutOnboardingStatus;
import com.rentit.repository.*;
import com.rentit.service.AuthService;
import com.rentit.service.EmailService;
import com.rentit.service.TokenBlacklistService;
import com.rentit.util.JwtUtil;
import jakarta.servlet.FilterChain;
import jakarta.servlet.http.HttpServletRequest;
import jakarta.servlet.http.HttpServletResponse;
import jakarta.validation.ConstraintViolation;
import jakarta.validation.Validation;
import jakarta.validation.Validator;
import jakarta.validation.ValidatorFactory;
import org.junit.jupiter.api.BeforeAll;
import org.junit.jupiter.api.DisplayName;
import org.junit.jupiter.api.Test;
import org.mockito.Mockito;
import org.springframework.http.HttpStatus;
import org.springframework.http.ResponseEntity;
import org.springframework.mock.web.MockHttpServletRequest;
import org.springframework.security.access.AccessDeniedException;
import org.springframework.security.authentication.AuthenticationManager;
import org.springframework.security.authentication.BadCredentialsException;
import org.springframework.security.crypto.password.PasswordEncoder;
import org.springframework.web.cors.CorsConfiguration;
import org.springframework.web.cors.CorsConfigurationSource;
import org.springframework.web.server.ResponseStatusException;

import java.io.PrintWriter;
import java.io.StringWriter;
import java.time.LocalDateTime;
import java.util.HashMap;
import java.util.Optional;
import java.util.Set;
import java.util.UUID;

import static org.junit.jupiter.api.Assertions.*;
import static org.mockito.Mockito.*;

/**
 * Direct unit tests verifying all Milestone M2 backend remediation requirements.
 */
public class BackendRemediationM2Test {

    private static Validator validator;

    @BeforeAll
    public static void setUp() {
        ValidatorFactory factory = Validation.buildDefaultValidatorFactory();
        validator = factory.getValidator();
    }

    // ── BUG-BE-01: No "999999" backdoor in AuthService ────────────────────────

    @Test
    @DisplayName("BUG-BE-01: verifyOtp must reject '999999' backdoor when genuine OTP differs")
    public void testVerifyOtpRejectsBackdoor() {
        UserRepository userRepo = mock(UserRepository.class);
        UserProfileRepository profileRepo = mock(UserProfileRepository.class);
        BusinessOwnerRepository boRepo = mock(BusinessOwnerRepository.class);
        AdminUserRepository adminRepo = mock(AdminUserRepository.class);
        PasswordEncoder encoder = mock(PasswordEncoder.class);
        JwtUtil jwt = mock(JwtUtil.class);
        AuthenticationManager authMgr = mock(AuthenticationManager.class);
        EmailService emailSvc = mock(EmailService.class);
        TokenBlacklistService blacklist = mock(TokenBlacklistService.class);

        AuthService authService = new AuthService(
            userRepo, profileRepo, boRepo, adminRepo, encoder, jwt, authMgr, emailSvc, blacklist
        );

        User user = new User();
        user.setEmail("victim@gorentals.com");
        user.setIsActive(true);
        user.setResetToken("123456");
        user.setResetTokenExpiry(LocalDateTime.now().plusMinutes(5));

        when(userRepo.findByEmail("victim@gorentals.com")).thenReturn(Optional.of(user));

        // Backdoor attempt "999999" must throw BusinessException BAD_REQUEST
        BusinessException ex = assertThrows(BusinessException.class, () -> {
            authService.verifyOtp("victim@gorentals.com", "999999");
        });
        assertEquals("Invalid OTP code", ex.getMessage());

        // Correct OTP "123456" must succeed and generate a new UUID reset token
        String resetToken = authService.verifyOtp("victim@gorentals.com", "123456");
        assertNotNull(resetToken);
        assertNotEquals("123456", resetToken);
    }

    // ── BUG-BE-05: State Machine PENDING_PAYMENT → CONFIRMED ─────────────────

    @Test
    @DisplayName("BUG-BE-05: BookingStatus.PENDING_PAYMENT canTransitionTo CONFIRMED")
    public void testBookingStatusTransitions() {
        assertTrue(BookingStatus.PENDING_PAYMENT.canTransitionTo(BookingStatus.CONFIRMED),
            "PENDING_PAYMENT must allow transition to CONFIRMED for auto-approved rentals");
        assertTrue(BookingStatus.PENDING_PAYMENT.canTransitionTo(BookingStatus.PENDING));
        assertTrue(BookingStatus.PENDING_PAYMENT.canTransitionTo(BookingStatus.CANCELLED));
        assertFalse(BookingStatus.PENDING_PAYMENT.canTransitionTo(BookingStatus.IN_USE));
        assertFalse(BookingStatus.PENDING_PAYMENT.canTransitionTo(BookingStatus.COMPLETED));
    }

    // ── BUG-BE-07: OwnerPayoutAccountResponse Masking ─────────────────────────

    @Test
    @DisplayName("BUG-BE-07: OwnerPayoutAccountResponse masks bank details")
    public void testOwnerPayoutAccountResponseMasking() {
        UUID ownerId = UUID.randomUUID();
        OwnerPayoutAccount account = OwnerPayoutAccount.bank(ownerId, "1234567890123456", "HDFC0001234");
        assertEquals("****3456", account.maskedIdentifier());

        OwnerPayoutAccountResponse response = OwnerPayoutAccountResponse.from(account);
        assertNotNull(response);
        assertEquals(ownerId, response.getOwnerId());
        assertEquals("BANK", response.getAccountType());
        assertEquals("****3456", response.getMaskedIdentifier());
        assertEquals(PayoutOnboardingStatus.PENDING, response.getStatus());
    }

    // ── BUG-BE-08: Webhook exclusion in PaymentRateLimitFilter ────────────────

    @Test
    @DisplayName("BUG-BE-08: /api/webhooks/ is excluded from IP rate limiting")
    public void testWebhookRateLimitFilterExemption() throws Exception {
        PaymentRateLimitFilter filter = new PaymentRateLimitFilter(new HashMap<>());

        HttpServletRequest req = mock(HttpServletRequest.class);
        HttpServletResponse res = mock(HttpServletResponse.class);
        FilterChain chain = mock(FilterChain.class);

        when(req.getRequestURI()).thenReturn("/api/webhooks/razorpay");

        filter.doFilter(req, res, chain);

        // Webhook request should pass straight through filter chain without rate limiting
        verify(chain, times(1)).doFilter(req, res);
        verify(res, never()).setStatus(429);
    }

    // ── BUG-BE-11: Password complexity validation on ResetPasswordRequest ─────

    @Test
    @DisplayName("BUG-BE-11: ResetPasswordRequest enforces strong password pattern")
    public void testResetPasswordRequestComplexity() {
        ResetPasswordRequest weakReq = new ResetPasswordRequest();
        weakReq.setToken("valid-token-123");
        weakReq.setNewPassword("weakpass"); // no upper, no number, no special

        Set<ConstraintViolation<ResetPasswordRequest>> violations = validator.validate(weakReq);
        assertFalse(violations.isEmpty(), "Weak password on reset must fail validation");

        ResetPasswordRequest strongReq = new ResetPasswordRequest();
        strongReq.setToken("valid-token-123");
        strongReq.setNewPassword("StrongP@ssw0rd!");

        Set<ConstraintViolation<ResetPasswordRequest>> validViolations = validator.validate(strongReq);
        assertTrue(validViolations.isEmpty(), "Strong password on reset must pass validation");
    }

    // ── BUG-BE-13: GlobalExceptionHandler explicit handlers ───────────────────

    @Test
    @DisplayName("BUG-BE-13: GlobalExceptionHandler returns correct HTTP codes for specific exceptions")
    public void testGlobalExceptionHandler() {
        GlobalExceptionHandler handler = new GlobalExceptionHandler();

        // 1. ResponseStatusException (e.g. 404 NOT_FOUND)
        ResponseStatusException rse = new ResponseStatusException(HttpStatus.NOT_FOUND, "Item not found");
        ResponseEntity<?> rseResp = handler.handleResponseStatusException(rse, null);
        assertEquals(HttpStatus.NOT_FOUND, rseResp.getStatusCode());

        // 2. AccessDeniedException (403 FORBIDDEN)
        AccessDeniedException ade = new AccessDeniedException("User is not an admin");
        ResponseEntity<?> adeResp = handler.handleAccessDeniedException(ade, null);
        assertEquals(HttpStatus.FORBIDDEN, adeResp.getStatusCode());

        // 3. BadCredentialsException (401 UNAUTHORIZED)
        BadCredentialsException bce = new BadCredentialsException("Bad credentials");
        ResponseEntity<?> bceResp = handler.handleBadCredentialsException(bce, null);
        assertEquals(HttpStatus.UNAUTHORIZED, bceResp.getStatusCode());
    }

    // ── VULN-08: CorsConfig explicit allowed headers ──────────────────────────

    @Test
    @DisplayName("VULN-08: CorsConfig parses explicit allowed headers list without wildcards")
    public void testCorsAllowedHeaders() {
        CorsConfig corsConfig = new CorsConfig();
        // inject fields via reflection or helper
        org.springframework.test.util.ReflectionTestUtils.setField(corsConfig, "allowedOriginsString", "http://localhost:3000");
        org.springframework.test.util.ReflectionTestUtils.setField(corsConfig, "allowedMethodsString", "GET,POST,PUT,DELETE");
        org.springframework.test.util.ReflectionTestUtils.setField(corsConfig, "allowedHeadersString", "Content-Type,Authorization,X-Requested-With,X-Razorpay-Signature");
        org.springframework.test.util.ReflectionTestUtils.setField(corsConfig, "exposeHeadersString", "Authorization");
        org.springframework.test.util.ReflectionTestUtils.setField(corsConfig, "allowCredentials", true);
        org.springframework.test.util.ReflectionTestUtils.setField(corsConfig, "maxAge", 3600L);

        CorsConfigurationSource source = corsConfig.corsConfigurationSource();
        MockHttpServletRequest req = new MockHttpServletRequest("GET", "/api/test");

        CorsConfiguration config = source.getCorsConfiguration(req);
        assertNotNull(config);
        assertNotNull(config.getAllowedHeaders());
        assertFalse(config.getAllowedHeaders().contains("*"), "Allowed headers must not contain wildcard '*'");
        assertTrue(config.getAllowedHeaders().contains("Content-Type"));
        assertTrue(config.getAllowedHeaders().contains("Authorization"));
        assertTrue(config.getAllowedHeaders().contains("X-Razorpay-Signature"));
    }
}
