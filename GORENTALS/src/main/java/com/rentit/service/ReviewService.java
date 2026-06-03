package com.rentit.service;

import com.rentit.dto.trust.CreateReviewRequest;
import com.rentit.dto.trust.ModerateReviewRequest;
import com.rentit.dto.trust.ReviewResponse;
import com.rentit.exception.BusinessException;
import com.rentit.model.Booking;
import com.rentit.model.Review;
import com.rentit.model.User;
import com.rentit.model.enums.BookingStatus;
import com.rentit.model.enums.ReviewModerationStatus;
import com.rentit.repository.BookingRepository;
import com.rentit.repository.ReviewRepository;
import com.rentit.repository.UserRepository;
import lombok.RequiredArgsConstructor;
import lombok.extern.slf4j.Slf4j;
import org.springframework.stereotype.Service;
import org.springframework.transaction.annotation.Transactional;

import java.time.Instant;
import java.util.List;
import java.util.UUID;
import java.util.stream.Collectors;

@Slf4j
@Service
@RequiredArgsConstructor
public class ReviewService {

    private final ReviewRepository reviewRepository;
    private final BookingRepository bookingRepository;
    private final UserRepository userRepository;
    private final TrustScoreService trustScoreService;

    @Transactional
    public ReviewResponse createReview(CreateReviewRequest req, String reviewerEmail) {
        User reviewer = userRepository.findByEmail(reviewerEmail)
                .orElseThrow(() -> BusinessException.notFound("Reviewer", reviewerEmail));

        Booking booking = bookingRepository.findById(req.getBookingId())
                .orElseThrow(() -> BusinessException.notFound("Booking", req.getBookingId()));

        // Enforce Eligibility
        // 1. Verify completed booking
        if (booking.getBookingStatus() != BookingStatus.COMPLETED) {
            throw BusinessException.badRequest("Only completed bookings can be reviewed. Booking status is: " + booking.getBookingStatus());
        }

        // 2. Verify reviewer is renter or owner
        UUID renterId = booking.getRenter().getId();
        UUID ownerId = booking.getListing().getOwner().getId();
        UUID reviewerId = reviewer.getId();

        if (!reviewerId.equals(renterId) && !reviewerId.equals(ownerId)) {
            throw BusinessException.forbidden("You are not a participant in this booking");
        }

        // 3. Prevent duplicate reviews
        if (reviewRepository.existsByBookingIdAndReviewerId(booking.getId(), reviewerId)) {
            throw BusinessException.conflict("You have already reviewed this booking");
        }

        // Resolve reviewee
        UUID revieweeId = reviewerId.equals(renterId) ? ownerId : renterId;
        User reviewee = userRepository.findById(revieweeId)
                .orElseThrow(() -> BusinessException.notFound("Reviewee", revieweeId));

        // Create review
        Review review = Review.builder()
                .booking(booking)
                .reviewer(reviewer)
                .reviewee(reviewee)
                .rating(req.getRating())
                .reviewText(req.getReviewText())
                .moderationStatus(ReviewModerationStatus.APPROVED)
                .build();

        // Auto-moderation check
        autoModerate(review);

        Review saved = reviewRepository.saveAndFlush(review);
        log.info("Review created: {} by reviewer {} for reviewee {}", saved.getId(), reviewerId, revieweeId);

        // Recalculate trust scores and listing average rating (via native trigger or Java service)
        trustScoreService.recalculateTrustScore(revieweeId);

        return mapToResponse(saved);
    }

    @Transactional(readOnly = true)
    public List<ReviewResponse> getReviewsForListing(UUID listingId) {
        return reviewRepository.findActiveReviewsByListingId(listingId)
                .stream().map(this::mapToResponse).collect(Collectors.toList());
    }

    @Transactional(readOnly = true)
    public List<ReviewResponse> getReviewsForUser(UUID userId) {
        return reviewRepository.findByRevieweeId(userId)
                .stream().map(this::mapToResponse).collect(Collectors.toList());
    }

    @Transactional
    public ReviewResponse moderateReview(UUID reviewId, ModerateReviewRequest req, String adminEmail) {
        User admin = userRepository.findByEmail(adminEmail)
                .orElseThrow(() -> BusinessException.notFound("Admin", adminEmail));
        if (admin.getUserType() != User.UserType.ADMIN) {
            throw BusinessException.forbidden("Only administrators can moderate reviews");
        }

        Review review = reviewRepository.findById(reviewId)
                .orElseThrow(() -> BusinessException.notFound("Review", reviewId));

        ReviewModerationStatus status = ReviewModerationStatus.valueOf(req.getModerationStatus().toUpperCase());
        review.setModerationStatus(status);
        review.setModeratedBy(admin.getId());
        review.setModeratedAt(Instant.now());

        Review saved = reviewRepository.saveAndFlush(review);
        log.info("Review {} moderated by admin {}. status={}", reviewId, admin.getId(), status);

        // Recalculate reviewee score
        trustScoreService.recalculateTrustScore(review.getReviewee().getId());

        return mapToResponse(saved);
    }

    private void autoModerate(Review review) {
        String text = review.getReviewText();
        if (text != null) {
            String lower = text.toLowerCase();
            // Flag reviews with problematic keywords
            if (lower.contains("scam") || lower.contains("fraud") || lower.contains("fake")) {
                review.setModerationStatus(ReviewModerationStatus.PENDING_REVIEW);
                review.setModeratedAt(Instant.now());
                log.info("Review auto-flagged as PENDING_REVIEW (suspicious words check): booking={}", review.getBooking().getId());
            }
        }
        // Auto flag 1-star reviews to PENDING_REVIEW for quality check
        if (review.getRating() == 1) {
            review.setModerationStatus(ReviewModerationStatus.PENDING_REVIEW);
            review.setModeratedAt(Instant.now());
            log.info("Review auto-flagged as PENDING_REVIEW (1-star rating): booking={}", review.getBooking().getId());
        }
    }

    private ReviewResponse mapToResponse(Review review) {
        return ReviewResponse.builder()
                .id(review.getId())
                .bookingId(review.getBooking().getId())
                .reviewerId(review.getReviewer().getId())
                .reviewerName(review.getReviewer().getFullName())
                .revieweeId(review.getReviewee().getId())
                .revieweeName(review.getReviewee().getFullName())
                .rating(review.getRating())
                .reviewText(review.getReviewText())
                .moderationStatus(review.getModerationStatus().name())
                .createdAt(review.getCreatedAt())
                .build();
    }
}
