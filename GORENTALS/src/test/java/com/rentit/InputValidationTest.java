package com.rentit;

import com.rentit.dto.LoginRequest;
import com.rentit.dto.RegisterRequest;
import jakarta.validation.ConstraintViolation;
import jakarta.validation.Validation;
import jakarta.validation.Validator;
import jakarta.validation.ValidatorFactory;
import org.junit.jupiter.api.BeforeAll;
import org.junit.jupiter.api.Test;

import java.util.Set;

import static org.junit.jupiter.api.Assertions.*;

/**
 * Unit tests for DTO validation logic without loading Spring context.
 */
public class InputValidationTest {

    private static Validator validator;

    @BeforeAll
    public static void setUp() {
        ValidatorFactory factory = Validation.buildDefaultValidatorFactory();
        validator = factory.getValidator();
    }

    @Test
    public void testInvalidEmailValidation() {
        LoginRequest loginRequest = new LoginRequest("invalid-email", "password123");
        Set<ConstraintViolation<LoginRequest>> violations = validator.validate(loginRequest);
        
        assertFalse(violations.isEmpty(), "Should have validation errors for invalid email");
        assertTrue(violations.stream().anyMatch(v -> v.getMessage().contains("Email must be valid")));
    }

    @Test
    public void testValidLoginRequest() {
        LoginRequest loginRequest = new LoginRequest("test@example.com", "password123");
        Set<ConstraintViolation<LoginRequest>> violations = validator.validate(loginRequest);
        
        assertTrue(violations.isEmpty(), "Valid login should have no violations");
    }

    @Test
    public void testWeakPasswordValidation() {
        RegisterRequest registerRequest = new RegisterRequest();
        registerRequest.setFirstName("John");
        registerRequest.setLastName("Doe");
        registerRequest.setEmail("john@example.com");
        registerRequest.setPassword("weak");
        registerRequest.setPhoneNumber("+1234567890");
        
        Set<ConstraintViolation<RegisterRequest>> violations = validator.validate(registerRequest);
        
        assertFalse(violations.isEmpty(), "Weak password should fail validation");
        assertTrue(violations.stream().anyMatch(v -> v.getPropertyPath().toString().equals("password")));
    }

    @Test
    public void testResetPasswordValidation() {
        com.rentit.dto.ResetPasswordRequest weakReq = new com.rentit.dto.ResetPasswordRequest();
        weakReq.setToken("token-123");
        weakReq.setNewPassword("weak");
        Set<ConstraintViolation<com.rentit.dto.ResetPasswordRequest>> violations = validator.validate(weakReq);
        assertFalse(violations.isEmpty(), "Weak reset password should fail validation");
        assertTrue(violations.stream().anyMatch(v -> v.getPropertyPath().toString().equals("newPassword")));

        com.rentit.dto.ResetPasswordRequest strongReq = new com.rentit.dto.ResetPasswordRequest();
        strongReq.setToken("token-123");
        strongReq.setNewPassword("SecureP@ss123");
        Set<ConstraintViolation<com.rentit.dto.ResetPasswordRequest>> valid = validator.validate(strongReq);
        assertTrue(valid.isEmpty(), "Strong reset password should pass validation");
    }

    @Test
    public void testOwnerRegistrationValidation() {
        com.rentit.dto.OwnerRegistrationRequest ownerReq = new com.rentit.dto.OwnerRegistrationRequest();
        ownerReq.setFullName("Jane Owner");
        ownerReq.setEmail("owner@example.com");
        ownerReq.setPassword("weak");
        ownerReq.setPhone("+1987654321");
        ownerReq.setBusinessName("Jane Rentals");
        ownerReq.setBusinessType("LLC");
        ownerReq.setBusinessAddress("123 Market St");
        ownerReq.setBusinessCity("Bangalore");
        ownerReq.setBusinessState("Karnataka");
        ownerReq.setBusinessPincode("560001");
        ownerReq.setBusinessPhone("+1987654321");
        ownerReq.setBusinessEmail("business@example.com");

        Set<ConstraintViolation<com.rentit.dto.OwnerRegistrationRequest>> violations = validator.validate(ownerReq);
        assertFalse(violations.isEmpty(), "Weak password on owner registration should fail validation");
        assertTrue(violations.stream().anyMatch(v -> v.getPropertyPath().toString().equals("password")));
    }
}
