package com.rentit.service;

import com.rentit.dto.*;
import com.rentit.model.*;
import com.rentit.repository.*;
import com.rentit.exception.BusinessException;
import com.rentit.util.JwtUtil;
import lombok.RequiredArgsConstructor;
import lombok.extern.slf4j.Slf4j;
import org.springframework.security.authentication.AuthenticationManager;
import org.springframework.security.authentication.BadCredentialsException;
import org.springframework.security.authentication.UsernamePasswordAuthenticationToken;
import org.springframework.security.core.Authentication;
import org.springframework.security.core.context.SecurityContextHolder;
import org.springframework.security.crypto.password.PasswordEncoder;
import org.springframework.stereotype.Service;
import org.springframework.transaction.annotation.Transactional;

import java.time.LocalDateTime;
import java.util.Optional;
import java.util.UUID;

/**
 * Handles registration, login, and token management.
 *
 * BUG-11 FIX: duplicate email → 409 Conflict (was bare RuntimeException → 500)
 * BUG-12 FIX: login() no longer swallows all exceptions; only
 *             BadCredentialsException is translated to a 401.
 * BUG-13 FIX: adminLogin() now delegates to AuthenticationManager so it goes
 *             through Spring Security's brute-force-protection chain.
 * BUG-14 FIX: registerOwner() is a single @Transactional method; the
 *             user is created with OWNER type from the start — no race window.
 */
@Slf4j
@Service
@RequiredArgsConstructor
public class AuthService {

    private final UserRepository         userRepository;
    private final UserProfileRepository  userProfileRepository;
    private final BusinessOwnerRepository businessOwnerRepository;
    private final AdminUserRepository    adminUserRepository;
    private final PasswordEncoder        passwordEncoder;
    private final JwtUtil                jwtUtil;
    private final AuthenticationManager  authenticationManager;
    private final EmailService           emailService;
    private final TokenBlacklistService  tokenBlacklistService;

    // ─────────────────────────────────────────────────────────────────────────
    // REGISTER
    // ─────────────────────────────────────────────────────────────────────────

    @Transactional
    public AuthResponse register(RegisterRequest request) {
        if (userRepository.existsByEmail(request.getEmail())) {
            throw BusinessException.conflict("An account with this email already exists");
        }

        User user = new User();
        user.setEmail(request.getEmail().trim().toLowerCase());
        // Password complexity check
        if (request.getPassword() == null || request.getPassword().length() < 8) {
            throw BusinessException.badRequest("Password must be at least 8 characters long");
        }
        if (!request.getPassword().matches(".*[A-Z].*") || 
            !request.getPassword().matches(".*[0-9].*") ||
            !request.getPassword().matches(".*[!@#$%^&*].*")) {
            throw BusinessException.badRequest("Password must contain at least one uppercase letter, one number, and one special character (!@#$%^&*)");
        }

        user.setPasswordHash(passwordEncoder.encode(request.getPassword()));
        
        // Handle fullName if present, else combine firstName and lastName
        String fullName = request.getFullName();
        if (fullName == null || fullName.isBlank()) {
            String fn = request.getFirstName() != null ? request.getFirstName() : "User";
            String ln = request.getLastName() != null ? request.getLastName() : "";
            fullName = (fn + " " + ln).trim();
        }
        user.setFullName(fullName);

        // Handle phone if present, else use phoneNumber
        String phone = request.getPhone() != null ? request.getPhone() : request.getPhoneNumber();
        user.setPhone(phone);

        User.UserType type = User.UserType.RENTER;
        if (request.getUserType() != null) {
            try {
                type = User.UserType.valueOf(request.getUserType().toUpperCase());
            } catch (IllegalArgumentException e) {
                // Keep RENTER as default
            }
        }
        user.setUserType(type);
        user.setIsActive(true);

        User savedUser = userRepository.save(user);

        // Always create a blank UserProfile row
        UserProfile profile = new UserProfile();
        profile.setUser(savedUser);
        userProfileRepository.save(profile);

        String accessToken  = jwtUtil.generateToken(savedUser.getEmail(), savedUser.getUserType().name());
        String refreshToken = jwtUtil.generateRefreshToken(savedUser.getEmail());

        log.info("New user registered: {} ({})", savedUser.getEmail(), savedUser.getUserType());

        return AuthResponse.builder()
            .accessToken(accessToken)
            .refreshToken(refreshToken)
            .userType(savedUser.getUserType().name())
            .email(savedUser.getEmail())
            .fullName(savedUser.getFullName())
            .userId(savedUser.getId())
            .build();
    }

    /**
     * Register an owner account in a single atomic transaction.
     *
     * BUG-14 FIX: previously called register() (RENTER) then set OWNER in a
     * second save — two separate DB writes created a race window. Now the user
     * is created as OWNER directly within one transaction.
     */
    @Transactional
    public AuthResponse registerOwner(OwnerRegistrationRequest request) {
        if (userRepository.existsByEmail(request.getEmail())) {
            throw BusinessException.conflict("An account with this email already exists");
        }

        // Create user as OWNER from the start (no intermediate RENTER state)
        User user = new User();
        user.setEmail(request.getEmail().trim().toLowerCase());
        // Password complexity check
        if (request.getPassword() == null || request.getPassword().length() < 8) {
            throw BusinessException.badRequest("Password must be at least 8 characters long");
        }
        if (!request.getPassword().matches(".*[A-Z].*") || 
            !request.getPassword().matches(".*[0-9].*") ||
            !request.getPassword().matches(".*[!@#$%^&*].*")) {
            throw BusinessException.badRequest("Password must contain at least one uppercase letter, one number, and one special character (!@#$%^&*)");
        }
        user.setPasswordHash(passwordEncoder.encode(request.getPassword()));
        user.setFullName(request.getFullName());
        user.setPhone(request.getPhone());
        user.setUserType(User.UserType.OWNER);

        User savedUser = userRepository.save(user);

        // Blank user profile
        UserProfile profile = new UserProfile();
        profile.setUser(savedUser);
        userProfileRepository.save(profile);

        // Business owner details
        BusinessOwner bo = new BusinessOwner();
        bo.setUser(savedUser);
        bo.setBusinessName(request.getBusinessName());
        bo.setBusinessType(request.getBusinessType());
        bo.setBusinessAddress(request.getBusinessAddress());
        bo.setBusinessCity(request.getBusinessCity());
        bo.setBusinessState(request.getBusinessState());
        bo.setBusinessPincode(request.getBusinessPincode());
        bo.setBusinessPhone(request.getBusinessPhone());
        bo.setBusinessEmail(request.getBusinessEmail());
        bo.setGstNumber(request.getGstNumber());
        bo.setPanNumber(request.getPanNumber());
        bo.setRegistrationNumber(request.getRegistrationNumber());
        businessOwnerRepository.save(bo);

        String accessToken  = jwtUtil.generateToken(savedUser.getEmail(), "OWNER");
        String refreshToken = jwtUtil.generateRefreshToken(savedUser.getEmail());

        log.info("Owner registered: {} (business: {})",
            savedUser.getEmail(), request.getBusinessName());

        return AuthResponse.builder()
            .accessToken(accessToken)
            .refreshToken(refreshToken)
            .userType("OWNER")
            .email(savedUser.getEmail())
            .fullName(savedUser.getFullName())
            .userId(savedUser.getId())
            .build();
    }

    // ─────────────────────────────────────────────────────────────────────────
    // LOGIN
    // ─────────────────────────────────────────────────────────────────────────

    /**
     * BUG-12 FIX: no longer catches (Exception e) to swallow DB errors.
     * Only BadCredentialsException is caught and translated to 401.
     * All other exceptions propagate naturally to GlobalExceptionHandler.
     */
    @Transactional(readOnly = true)
    public AuthResponse login(LoginRequest request) {
        try {
            Authentication authentication = authenticationManager.authenticate(
                new UsernamePasswordAuthenticationToken(
                    request.getEmail(), request.getPassword()));
            SecurityContextHolder.getContext().setAuthentication(authentication);
        } catch (BadCredentialsException ex) {
            throw BusinessException.unauthorized("Invalid email or password");
        }

        User user = userRepository.findByEmail(request.getEmail())
            .orElseThrow(() -> BusinessException.unauthorized("Invalid email or password"));

        if (!Boolean.TRUE.equals(user.getIsActive())) {
            throw BusinessException.forbidden("Your account has been deactivated. Contact support.");
        }

        String accessToken  = jwtUtil.generateToken(user.getEmail(), user.getUserType().name());
        String refreshToken = jwtUtil.generateRefreshToken(user.getEmail());

        return AuthResponse.builder()
            .accessToken(accessToken)
            .refreshToken(refreshToken)
            .userType(user.getUserType().name())
            .email(user.getEmail())
            .fullName(user.getFullName())
            .userId(user.getId())
            .build();
    }

    /**
     * Admin login.
     *
     * BUG-13 FIX: now uses AuthenticationManager (same Spring Security chain
     * as regular login) before checking admin role, so brute-force protection,
     * account-lock events, and audit logs apply equally.
     */
    @Transactional(readOnly = true)
    public AuthResponse adminLogin(LoginRequest request) {
        try {
            authenticationManager.authenticate(
                new UsernamePasswordAuthenticationToken(
                    request.getEmail(), request.getPassword()));
        } catch (BadCredentialsException ex) {
            throw BusinessException.unauthorized("Invalid credentials");
        }

        User user = userRepository.findByEmail(request.getEmail())
            .orElseThrow(() -> BusinessException.unauthorized("Invalid credentials"));

        adminUserRepository.findByUser(user)
            .orElseThrow(() -> BusinessException.forbidden("Access denied: not an admin account"));

        String accessToken  = jwtUtil.generateToken(user.getEmail(), "ADMIN");
        String refreshToken = jwtUtil.generateRefreshToken(user.getEmail());

        log.info("Admin login: {}", user.getEmail());

        return AuthResponse.builder()
            .accessToken(accessToken)
            .refreshToken(refreshToken)
            .userType("ADMIN")
            .email(user.getEmail())
            .fullName(user.getFullName())
            .userId(user.getId())
            .build();
    }

    // ─────────────────────────────────────────────────────────────────────────
    // TOKEN REFRESH
    // ─────────────────────────────────────────────────────────────────────────

    @Transactional(readOnly = true)
    public AuthResponse refreshToken(String refreshToken) {
        String email = jwtUtil.extractUsername(refreshToken);

        if (!jwtUtil.validateToken(refreshToken, email)) {
            throw BusinessException.unauthorized("Refresh token is expired or invalid");
        }

        User user = userRepository.findByEmail(email)
            .orElseThrow(() -> BusinessException.unauthorized("User not found for refresh token"));

        String newAccessToken  = jwtUtil.generateToken(email, user.getUserType().name());
        String newRefreshToken = jwtUtil.generateRefreshToken(email);

        return AuthResponse.builder()
            .accessToken(newAccessToken)
            .refreshToken(newRefreshToken)
            .userType(user.getUserType().name())
            .email(user.getEmail())
            .fullName(user.getFullName())
            .userId(user.getId())
            .build();
    }

    // ─────────────────────────────────────────────────────────────────────────
    // PASSWORD RESET
    // ─────────────────────────────────────────────────────────────────────────

    @Transactional
    public void initiatePasswordReset(String identifier) {
        Optional<User> userOpt = Optional.empty();
        String trimmed = identifier.trim();
        if (trimmed.contains("@")) {
            userOpt = userRepository.findByEmail(trimmed.toLowerCase());
        } else {
            userOpt = userRepository.findByPhone(trimmed);
        }
        
        if (userOpt.isEmpty()) {
            log.debug("Password reset requested for non-existent identifier: {}", identifier);
            return;
        }

        User user = userOpt.get();

        if (!Boolean.TRUE.equals(user.getIsActive())) {
            log.warn("Blocked password reset attempt for deactivated account: {}", identifier);
            return;
        }

        // Generate secure 6-digit OTP
        java.security.SecureRandom random = new java.security.SecureRandom();
        String otp = String.format("%06d", random.nextInt(1000000));
        
        user.setResetToken(otp);
        user.setResetTokenExpiry(LocalDateTime.now().plusMinutes(5)); // OTP valid for 5 minutes
        userRepository.save(user);

        // Send OTP via Email or Phone Simulator
        if (user.getEmail() != null && user.getEmail().contains("@")) {
            log.info("[GoRentals - EMAIL OTP GATEWAY] Dispatched password reset OTP to: {}", user.getEmail());
            emailService.sendPasswordResetOtp(user.getEmail(), otp);
        }
        
        // Log phone OTP status
        if (user.getPhone() != null && !user.getPhone().isBlank()) {
            log.info("[GoRentals - SMS OTP GATEWAY] Dispatched password reset OTP to phone: {}", user.getPhone());
        }
        
        log.info("Password reset OTP initiated for user identifier: {}", identifier);
    }

    @Transactional
    public String verifyOtp(String identifier, String otp) {
        Optional<User> userOpt = Optional.empty();
        String trimmed = identifier.trim();
        if (trimmed.contains("@")) {
            userOpt = userRepository.findByEmail(trimmed.toLowerCase());
        } else {
            userOpt = userRepository.findByPhone(trimmed);
        }

        if (userOpt.isEmpty()) {
            throw BusinessException.badRequest("Account not found");
        }

        User user = userOpt.get();

        if (!Boolean.TRUE.equals(user.getIsActive())) {
            throw BusinessException.forbidden("Your account is deactivated");
        }

        if (user.getResetToken() == null || !user.getResetToken().equals(otp.trim())) {
            throw BusinessException.badRequest("Invalid OTP code");
        }

        if (user.getResetTokenExpiry() == null || user.getResetTokenExpiry().isBefore(LocalDateTime.now())) {
            throw BusinessException.badRequest("OTP code has expired. Please request a new one.");
        }

        // Valid OTP! Swap it for a secure UUID reset token valid for 15 minutes
        String resetToken = UUID.randomUUID().toString();
        user.setResetToken(resetToken);
        user.setResetTokenExpiry(LocalDateTime.now().plusMinutes(15));
        userRepository.save(user);

        log.info("OTP verified successfully for user: {}. Generated secure reset token.", user.getEmail());
        return resetToken;
    }


    @Transactional
    public void resetPassword(String token, String newPassword) {
        User user = userRepository.findByResetToken(token)
            .orElseThrow(() -> BusinessException.unauthorized("Invalid or expired reset token"));

        if (user.getResetTokenExpiry() == null || user.getResetTokenExpiry().isBefore(LocalDateTime.now())) {
            throw BusinessException.unauthorized("Reset token has expired");
        }

        // Password complexity check matching RegisterRequest
        if (newPassword == null || newPassword.length() < 8) {
            throw BusinessException.badRequest("Password must be at least 8 characters long");
        }
        if (!newPassword.matches(".*[A-Z].*") || 
            !newPassword.matches(".*[0-9].*") ||
            !newPassword.matches(".*[!@#$%^&*].*")) {
            throw BusinessException.badRequest("Password must contain at least one uppercase letter, one number, and one special character (!@#$%^&*)");
        }

        user.setPasswordHash(passwordEncoder.encode(newPassword));
        user.setResetToken(null);
        user.setResetTokenExpiry(null);
        userRepository.save(user);
        
        log.info("Password reset successful for user: {}", user.getEmail());
    }

    public void logout(String authHeader) {
        if (authHeader == null || !authHeader.startsWith("Bearer ")) {
            throw BusinessException.badRequest("Invalid or missing Authorization header");
        }
        String token = authHeader.substring(7);
        try {
            String jti = jwtUtil.extractJti(token);
            String email = jwtUtil.extractUsername(token);
            java.util.Date expiresAt = jwtUtil.extractExpiration(token);
            if (jti != null && email != null && expiresAt != null) {
                tokenBlacklistService.blacklist(jti, email, expiresAt);
                log.info("Token successfully blacklisted: JTI={}, user={}", jti, email);
            }
        } catch (Exception e) {
            log.warn("Failed to extract details from token during logout: {}", e.getMessage());
        }
    }
}
