package com.rentit.service;

import com.rentit.dto.trust.CreateReviewRequest;
import com.rentit.dto.trust.ModerateReviewRequest;
import com.rentit.dto.trust.ReviewResponse;
import com.rentit.exception.BusinessException;
import com.rentit.model.Booking;
import com.rentit.model.Listing;
import com.rentit.model.Review;
import com.rentit.model.User;
import com.rentit.model.enums.BookingStatus;
import com.rentit.model.enums.ReviewModerationStatus;
import com.rentit.repository.BookingRepository;
import com.rentit.repository.ReviewRepository;
import com.rentit.repository.UserRepository;
import org.junit.jupiter.api.BeforeEach;
import org.junit.jupiter.api.DisplayName;
import org.junit.jupiter.api.Test;
import org.junit.jupiter.api.extension.ExtendWith;
import org.mockito.InjectMocks;
import org.mockito.Mock;
import org.mockito.junit.jupiter.MockitoExtension;

import java.math.BigDecimal;
import java.util.Optional;
import java.util.UUID;

import static org.assertj.core.api.Assertions.*;
import static org.mockito.ArgumentMatchers.any;
import static org.mockito.Mockito.*;

@ExtendWith(MockitoExtension.class)
class ReviewServiceTest {

    @Mock
    private ReviewRepository reviewRepository;
    @Mock
    private BookingRepository bookingRepository;
    @Mock
    private UserRepository userRepository;
    @Mock
    private TrustScoreService trustScoreService;

    @InjectMocks
    private ReviewService reviewService;

    private User renter;
    private User owner;
    private User admin;
    private Listing listing;
    private Booking booking;

    @BeforeEach
    void setUp() {
        renter = User.builder()
                .id(UUID.randomUUID())
                .email("renter@example.com")
                .fullName("Renter Test")
                .userType(User.UserType.RENTER)
                .isActive(true)
                .build();

        owner = User.builder()
                .id(UUID.randomUUID())
                .email("owner@example.com")
                .fullName("Owner Test")
                .userType(User.UserType.OWNER)
                .isActive(true)
                .build();

        admin = User.builder()
                .id(UUID.randomUUID())
                .email("admin@example.com")
                .fullName("Admin Test")
                .userType(User.UserType.ADMIN)
                .isActive(true)
                .build();

        listing = Listing.builder()
                .id(UUID.randomUUID())
                .owner(owner)
                .title("Premium Test Item")
                .pricePerDay(new BigDecimal("100.00"))
                .isAvailable(true)
                .build();

        booking = Booking.builder()
                .id(UUID.randomUUID())
                .listing(listing)
                .renter(renter)
                .bookingStatus(BookingStatus.COMPLETED)
                .build();
    }

    @Test
    @DisplayName("Successfully create an approved review")
    void createReviewApprovedSuccess() {
        CreateReviewRequest req = new CreateReviewRequest();
        req.setBookingId(booking.getId());
        req.setRating(5);
        req.setReviewText("Excellent service and clean item!");

        when(userRepository.findByEmail(renter.getEmail())).thenReturn(Optional.of(renter));
        when(bookingRepository.findById(booking.getId())).thenReturn(Optional.of(booking));
        when(reviewRepository.existsByBookingIdAndReviewerId(booking.getId(), renter.getId())).thenReturn(false);
        when(userRepository.findById(owner.getId())).thenReturn(Optional.of(owner));
        
        when(reviewRepository.saveAndFlush(any(Review.class))).thenAnswer(invocation -> {
            Review r = invocation.getArgument(0);
            r.setId(UUID.randomUUID());
            return r;
        });

        ReviewResponse resp = reviewService.createReview(req, renter.getEmail());

        assertThat(resp).isNotNull();
        assertThat(resp.getId()).isNotNull();
        assertThat(resp.getRating()).isEqualTo(5);
        assertThat(resp.getReviewText()).isEqualTo("Excellent service and clean item!");
        assertThat(resp.getModerationStatus()).isEqualTo("APPROVED");
        assertThat(resp.getReviewerId()).isEqualTo(renter.getId());
        assertThat(resp.getRevieweeId()).isEqualTo(owner.getId());

        verify(trustScoreService, times(1)).recalculateTrustScore(owner.getId());
    }

    @Test
    @DisplayName("Fail to create review when booking is not completed")
    void createReviewThrowsWhenBookingNotCompleted() {
        booking.setBookingStatus(BookingStatus.CONFIRMED);

        CreateReviewRequest req = new CreateReviewRequest();
        req.setBookingId(booking.getId());
        req.setRating(5);
        req.setReviewText("Excellent service and clean item!");

        when(userRepository.findByEmail(renter.getEmail())).thenReturn(Optional.of(renter));
        when(bookingRepository.findById(booking.getId())).thenReturn(Optional.of(booking));

        assertThatThrownBy(() -> reviewService.createReview(req, renter.getEmail()))
                .isInstanceOf(BusinessException.class)
                .hasMessageContaining("Only completed bookings can be reviewed");

        verifyNoInteractions(reviewRepository, trustScoreService);
    }

    @Test
    @DisplayName("Fail to create review when reviewer is not renter or owner")
    void createReviewThrowsWhenNotParticipant() {
        User thirdParty = User.builder()
                .id(UUID.randomUUID())
                .email("thirdparty@example.com")
                .fullName("Third Party")
                .userType(User.UserType.RENTER)
                .isActive(true)
                .build();

        CreateReviewRequest req = new CreateReviewRequest();
        req.setBookingId(booking.getId());
        req.setRating(5);
        req.setReviewText("Excellent service and clean item!");

        when(userRepository.findByEmail(thirdParty.getEmail())).thenReturn(Optional.of(thirdParty));
        when(bookingRepository.findById(booking.getId())).thenReturn(Optional.of(booking));

        assertThatThrownBy(() -> reviewService.createReview(req, thirdParty.getEmail()))
                .isInstanceOf(BusinessException.class)
                .hasMessageContaining("You are not a participant in this booking");

        verifyNoInteractions(reviewRepository, trustScoreService);
    }

    @Test
    @DisplayName("Fail to create review when duplicate review submitted")
    void createReviewThrowsForDuplicate() {
        CreateReviewRequest req = new CreateReviewRequest();
        req.setBookingId(booking.getId());
        req.setRating(5);
        req.setReviewText("Excellent service and clean item!");

        when(userRepository.findByEmail(renter.getEmail())).thenReturn(Optional.of(renter));
        when(bookingRepository.findById(booking.getId())).thenReturn(Optional.of(booking));
        when(reviewRepository.existsByBookingIdAndReviewerId(booking.getId(), renter.getId())).thenReturn(true);

        assertThatThrownBy(() -> reviewService.createReview(req, renter.getEmail()))
                .isInstanceOf(BusinessException.class)
                .hasMessageContaining("already reviewed this booking");

        verify(reviewRepository, never()).saveAndFlush(any());
        verifyNoInteractions(trustScoreService);
    }

    @Test
    @DisplayName("Auto-flags review with PENDING_REVIEW if rating is 1")
    void createReviewAutoFlagsOneStar() {
        CreateReviewRequest req = new CreateReviewRequest();
        req.setBookingId(booking.getId());
        req.setRating(1);
        req.setReviewText("Terrible experience, would not rent again!");

        when(userRepository.findByEmail(renter.getEmail())).thenReturn(Optional.of(renter));
        when(bookingRepository.findById(booking.getId())).thenReturn(Optional.of(booking));
        when(reviewRepository.existsByBookingIdAndReviewerId(booking.getId(), renter.getId())).thenReturn(false);
        when(userRepository.findById(owner.getId())).thenReturn(Optional.of(owner));
        
        when(reviewRepository.saveAndFlush(any(Review.class))).thenAnswer(invocation -> {
            Review r = invocation.getArgument(0);
            r.setId(UUID.randomUUID());
            return r;
        });

        ReviewResponse resp = reviewService.createReview(req, renter.getEmail());

        assertThat(resp).isNotNull();
        assertThat(resp.getModerationStatus()).isEqualTo("PENDING_REVIEW");
    }

    @Test
    @DisplayName("Auto-flags review with PENDING_REVIEW if scam keyword is present")
    void createReviewAutoFlagsScamKeyword() {
        CreateReviewRequest req = new CreateReviewRequest();
        req.setBookingId(booking.getId());
        req.setRating(4);
        req.setReviewText("The item works, but this owner is a scam artist.");

        when(userRepository.findByEmail(renter.getEmail())).thenReturn(Optional.of(renter));
        when(bookingRepository.findById(booking.getId())).thenReturn(Optional.of(booking));
        when(reviewRepository.existsByBookingIdAndReviewerId(booking.getId(), renter.getId())).thenReturn(false);
        when(userRepository.findById(owner.getId())).thenReturn(Optional.of(owner));
        
        when(reviewRepository.saveAndFlush(any(Review.class))).thenAnswer(invocation -> {
            Review r = invocation.getArgument(0);
            r.setId(UUID.randomUUID());
            return r;
        });

        ReviewResponse resp = reviewService.createReview(req, renter.getEmail());

        assertThat(resp).isNotNull();
        assertThat(resp.getModerationStatus()).isEqualTo("PENDING_REVIEW");
    }

    @Test
    @DisplayName("Moderate review successfully by admin")
    void moderateReviewSuccess() {
        Review review = Review.builder()
                .id(UUID.randomUUID())
                .booking(booking)
                .reviewer(renter)
                .reviewee(owner)
                .rating(1)
                .reviewText("Terrible experience!")
                .moderationStatus(ReviewModerationStatus.PENDING_REVIEW)
                .build();

        ModerateReviewRequest modReq = new ModerateReviewRequest();
        modReq.setModerationStatus("APPROVED");

        when(userRepository.findByEmail(admin.getEmail())).thenReturn(Optional.of(admin));
        when(reviewRepository.findById(review.getId())).thenReturn(Optional.of(review));
        when(reviewRepository.saveAndFlush(any(Review.class))).thenAnswer(invocation -> invocation.getArgument(0));

        ReviewResponse resp = reviewService.moderateReview(review.getId(), modReq, admin.getEmail());

        assertThat(resp).isNotNull();
        assertThat(resp.getModerationStatus()).isEqualTo("APPROVED");
        verify(trustScoreService, times(1)).recalculateTrustScore(owner.getId());
    }

    @Test
    @DisplayName("Fail moderation when moderator is not admin")
    void moderateReviewThrowsForNonAdmin() {
        ModerateReviewRequest modReq = new ModerateReviewRequest();
        modReq.setModerationStatus("APPROVED");

        when(userRepository.findByEmail(owner.getEmail())).thenReturn(Optional.of(owner));

        assertThatThrownBy(() -> reviewService.moderateReview(UUID.randomUUID(), modReq, owner.getEmail()))
                .isInstanceOf(BusinessException.class)
                .hasMessageContaining("Only administrators can moderate reviews");

        verifyNoInteractions(reviewRepository, trustScoreService);
    }
}
