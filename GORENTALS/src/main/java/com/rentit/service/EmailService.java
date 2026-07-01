package com.rentit.service;

import lombok.RequiredArgsConstructor;
import lombok.extern.slf4j.Slf4j;
import org.springframework.beans.factory.annotation.Value;
import org.springframework.mail.SimpleMailMessage;
import org.springframework.mail.javamail.JavaMailSender;
import org.springframework.scheduling.annotation.Async;
import org.springframework.stereotype.Service;

@Slf4j
@Service
@RequiredArgsConstructor
public class EmailService {

    private final JavaMailSender mailSender;

    @Value("${spring.mail.username:noreply@gorentals.com}")
    private String fromEmail;

    @Value("${app.frontend-url:http://localhost:3000}")
    private String frontendUrl;

    @Async
    public void sendPasswordResetEmail(String to, String token) {
        try {
            String resetUrl = frontendUrl + "/reset-password?token=" + token;
            
            SimpleMailMessage message = new SimpleMailMessage();
            message.setFrom(fromEmail);
            message.setTo(to);
            message.setSubject("GoRentals - Password Reset Request");
            message.setText("To reset your password, click the link below:\n\n" +
                            resetUrl + "\n\n" +
                            "This link will expire in 1 hour.");
            
            mailSender.send(message);
            log.info("Password reset email sent to {}", to);
        } catch (Exception e) {
            log.error("Failed to send password reset email to {}", to, e);
        }
    }

    @Async
    public void sendPasswordResetOtp(String to, String otp) {
        try {
            SimpleMailMessage message = new SimpleMailMessage();
            message.setFrom(fromEmail);
            message.setTo(to);
            message.setSubject("GoRentals - Password Reset Verification OTP");
            message.setText("Hello,\n\n" +
                            "Your password reset verification code is:\n\n" +
                            "👉  " + otp + "  👈\n\n" +
                            "This OTP is valid for 5 minutes. Do not share this code with anyone.");
            
            mailSender.send(message);
            log.info("Password reset OTP email sent successfully to {}", to);
        } catch (Exception e) {
            log.error("Failed to send password reset OTP to {}", to, e);
        }
    }

    @Async
    public void sendBookingConfirmationEmail(String to, String bookingId, String title, String totalAmount) {
        try {
            SimpleMailMessage message = new SimpleMailMessage();
            message.setFrom(fromEmail);
            message.setTo(to);
            message.setSubject("GoRentals - Booking Confirmed!");
            message.setText("Hello,\n\n" +
                            "Your booking request for '" + title + "' has been confirmed.\n" +
                            "Booking ID: " + bookingId + "\n" +
                            "Total Amount: INR " + totalAmount + "\n\n" +
                            "Thank you for renting with GoRentals!");
            
            mailSender.send(message);
            log.info("Booking confirmation email sent successfully to {}", to);
        } catch (Exception e) {
            log.error("Failed to send booking confirmation email to {}", to, e);
        }
    }

    @Async
    public void sendPaymentNotificationEmail(String to, String bookingId, String amount, String kind) {
        try {
            SimpleMailMessage message = new SimpleMailMessage();
            message.setFrom(fromEmail);
            message.setTo(to);
            message.setSubject("GoRentals - Payment Received");
            message.setText("Hello,\n\n" +
                            "We have successfully received your " + kind + " payment of INR " + amount + " for booking ID " + bookingId + ".\n\n" +
                            "Warm regards,\n" +
                            "GoRentals Team");
            
            mailSender.send(message);
            log.info("Payment notification email sent successfully to {}", to);
        } catch (Exception e) {
            log.error("Failed to send payment notification email to {}", to, e);
        }
    }

    @Async
    public void sendBookingCancellationEmail(String to, String bookingId, String title, String reason) {
        try {
            SimpleMailMessage message = new SimpleMailMessage();
            message.setFrom(fromEmail);
            message.setTo(to);
            message.setSubject("GoRentals - Booking Cancelled");
            message.setText("Hello,\n\n" +
                            "The booking for '" + title + "' (ID: " + bookingId + ") has been cancelled.\n" +
                            "Reason: " + reason + "\n\n" +
                            "If you are eligible for a refund, it will be processed automatically to your source account.");
            
            mailSender.send(message);
            log.info("Booking cancellation email sent successfully to {}", to);
        } catch (Exception e) {
            log.error("Failed to send booking cancellation email to {}", to, e);
        }
    }
}
