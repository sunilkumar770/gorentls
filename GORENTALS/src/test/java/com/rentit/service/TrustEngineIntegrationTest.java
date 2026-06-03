package com.rentit.service;

import com.rentit.testconfig.IntegrationTestBase;
import com.rentit.dto.trust.CreateReviewRequest;
import com.rentit.dto.trust.ModerateReviewRequest;
import com.rentit.dto.trust.ReviewResponse;
import com.rentit.dto.trust.TrustScoreResponse;
import com.rentit.exception.BusinessException;
import com.rentit.model.*;
import com.rentit.model.enums.BookingStatus;
import com.rentit.model.enums.ReviewModerationStatus;
import com.rentit.repository.*;
import org.junit.jupiter.api.*;
import org.springframework.beans.factory.annotation.Autowired;
import org.springframework.transaction.annotation.Transactional;

import java.math.BigDecimal;
import java.time.LocalDate;
import java.util.UUID;

import static org.assertj.core.api.Assertions.*;

@TestMethodOrder(MethodOrderer.OrderAnnotation.class)
class TrustEngineIntegrationTest extends IntegrationTestBase {

    @Autowired ReviewService reviewService;
    @Autowired TrustScoreService trustScoreService;
    @Autowired BookingRepository bookingRepository;
    @Autowired UserRepository userRepository;
    @Autowired ListingRepository listingRepository;
    @Autowired ReviewRepository reviewRepository;
    @Autowired TrustScoreRepository trustScoreRepository;

    private User renter;
    private User owner;
    private User admin;
    private Listing listing;
    private Booking booking;

    @BeforeEach
    void setUp() {
        // Create renter
        renter = User.builder()
                .email("renter_" + UUID.randomUUID().toString().substring(0, 6) + "@example.com")
                .fullName("Renter Test")
                .userType(User.UserType.RENTER)
                .isActive(true)
                .build();
        userRepository.save(renter);

        // Create owner
        owner = User.builder()
                .email("owner_" + UUID.randomUUID().toString().substring(0, 6) + "@example.com")
                .fullName("Owner Test")
                .userType(User.UserType.OWNER)
                .isActive(true)
                .build();
        userRepository.save(owner);

        // Create admin
        admin = User.builder()
                .email("admin_" + UUID.randomUUID().toString().substring(0, 6) + "@example.com")
                .fullName("Admin Test")
                .userType(User.UserType.ADMIN)
                .isActive(true)
                .build();
        userRepository.save(admin);

        // Create listing
        listing = Listing.builder()
                .owner(owner)
                .title("Premium Test Item")
                .description("A high quality test item.")
                .pricePerDay(new BigDecimal("100.00"))
                .securityDeposit(new BigDecimal("200.00"))
                .isAvailable(true)
                .isPublished(true)
                .build();
        listingRepository.save(listing);

        // Create booking
        booking = Booking.builder()
                .listing(listing)
                .renter(renter)
                .startDate(LocalDate.now().plusDays(1))
                .endDate(LocalDate.now().plusDays(5))
                .totalDays(4)
                .rentalAmount(new BigDecimal("400.00"))
                .securityDeposit(new BigDecimal("200.00"))
                .totalAmount(new BigDecimal("600.00"))
                .bookingStatus(BookingStatus.COMPLETED) // completed by default for eligible tests
                .build();
        bookingRepository.save(booking);
    }

    @AfterEach
    void tearDown() {
        reviewRepository.deleteAll();
        bookingRepository.deleteAll();
        listingRepository.deleteAll();
        userRepository.deleteAll();
    }

    @Test
    @DisplayName("createReview() successfully creates review for a completed booking")
    @Transactional
    void createReviewSuccess() {
        CreateReviewRequest req = new CreateReviewRequest();
        req.setBookingId(booking.getId());
        req.setRating(5);
        req.setReviewText("Excellent service and clean item!");

        ReviewResponse resp = reviewService.createReview(req, renter.getEmail());

        assertThat(resp.getId()).isNotNull();
        assertThat(resp.getRating()).isEqualTo(5);
        assertThat(resp.getReviewText()).isEqualTo("Excellent service and clean item!");
        assertThat(resp.getModerationStatus()).isEqualTo("APPROVED");
        assertThat(resp.getReviewerId()).isEqualTo(renter.getId());
        assertThat(resp.getRevieweeId()).isEqualTo(owner.getId());
    }

    @Test
    @DisplayName("createReview() throws BusinessException if booking is not completed")
    void createReviewThrowsWhenNotCompleted() {
        booking.setBookingStatus(BookingStatus.CONFIRMED);
        bookingRepository.save(booking);

        CreateReviewRequest req = new CreateReviewRequest();
        req.setBookingId(booking.getId());
        req.setRating(5);
        req.setReviewText("Excellent service and clean item!");

        assertThatThrownBy(() -> reviewService.createReview(req, renter.getEmail()))
                .isInstanceOf(BusinessException.class)
                .hasMessageContaining("Only completed bookings can be reviewed");
    }

    @Test
    @DisplayName("createReview() throws BusinessException if reviewer is not renter or owner")
    void createReviewThrowsWhenNotParticipant() {
        User thirdParty = User.builder()
                .email("thirdparty@example.com")
                .fullName("Third Party")
                .userType(User.UserType.RENTER)
                .isActive(true)
                .build();
        userRepository.save(thirdParty);

        CreateReviewRequest req = new CreateReviewRequest();
        req.setBookingId(booking.getId());
        req.setRating(5);
        req.setReviewText("Excellent service and clean item!");

        assertThatThrownBy(() -> reviewService.createReview(req, thirdParty.getEmail()))
                .isInstanceOf(BusinessException.class)
                .hasMessageContaining("You are not a participant in this booking");
    }

    @Test
    @DisplayName("createReview() throws BusinessException if duplicate review submitted")
    @Transactional
    void createReviewThrowsForDuplicate() {
        CreateReviewRequest req = new CreateReviewRequest();
        req.setBookingId(booking.getId());
        req.setRating(5);
        req.setReviewText("Excellent service and clean item!");

        reviewService.createReview(req, renter.getEmail());

        // Attempt duplicate review
        assertThatThrownBy(() -> reviewService.createReview(req, renter.getEmail()))
                .isInstanceOf(BusinessException.class)
                .hasMessageContaining("already reviewed this booking");
    }

    @Test
    @DisplayName("createReview() auto-flags review with PENDING_REVIEW if suspicious words are present")
    @Transactional
    void createReviewAutoFlagsSuspiciousWords() {
        CreateReviewRequest req = new CreateReviewRequest();
        req.setBookingId(booking.getId());
        req.setRating(5);
        req.setReviewText("This is a total scam. The item was broken.");

        ReviewResponse resp = reviewService.createReview(req, renter.getEmail());
        assertThat(resp.getModerationStatus()).isEqualTo("PENDING_REVIEW");

        CreateReviewRequest req2 = new CreateReviewRequest();
        req2.setBookingId(booking.getId());
        req2.setRating(5);
        req2.setReviewText("The renter is a fraud and fake!");
        
        // Use a separate transaction context since the trigger is booking-linked and duplicate checks apply.
        // But renter has reviewed. Renter can't do another review, but OWNER can review the Renter!
        ReviewResponse resp2 = reviewService.createReview(req2, owner.getEmail());
        assertThat(resp2.getModerationStatus()).isEqualTo("PENDING_REVIEW");
    }

    @Test
    @DisplayName("createReview() auto-flags review with PENDING_REVIEW for 1-star ratings")
    @Transactional
    void createReviewAutoFlagsOneStar() {
        CreateReviewRequest req = new CreateReviewRequest();
        req.setBookingId(booking.getId());
        req.setRating(1);
        req.setReviewText("Very bad experience with this rental.");

        ReviewResponse resp = reviewService.createReview(req, renter.getEmail());
        assertThat(resp.getModerationStatus()).isEqualTo("PENDING_REVIEW");
    }

    @Test
    @DisplayName("moderateReview() updates moderation status by administrator")
    @Transactional
    void moderateReviewUpdatesStatus() {
        CreateReviewRequest req = new CreateReviewRequest();
        req.setBookingId(booking.getId());
        req.setRating(1);
        req.setReviewText("Very bad experience with this rental.");

        ReviewResponse created = reviewService.createReview(req, renter.getEmail());
        assertThat(created.getModerationStatus()).isEqualTo("PENDING_REVIEW");

        ModerateReviewRequest modReq = new ModerateReviewRequest();
        modReq.setModerationStatus("APPROVED");

        ReviewResponse moderated = reviewService.moderateReview(created.getId(), modReq, admin.getEmail());
        assertThat(moderated.getModerationStatus()).isEqualTo("APPROVED");
    }

    @Test
    @DisplayName("moderateReview() throws BusinessException if non-admin tries to moderate")
    @Transactional
    void moderateReviewThrowsForNonAdmin() {
        CreateReviewRequest req = new CreateReviewRequest();
        req.setBookingId(booking.getId());
        req.setRating(1);
        req.setReviewText("Very bad experience with this rental.");

        ReviewResponse created = reviewService.createReview(req, renter.getEmail());

        ModerateReviewRequest modReq = new ModerateReviewRequest();
        modReq.setModerationStatus("APPROVED");

        assertThatThrownBy(() -> reviewService.moderateReview(created.getId(), modReq, owner.getEmail()))
                .isInstanceOf(BusinessException.class)
                .hasMessageContaining("Only administrators can moderate reviews");
    }

    @Test
    @DisplayName("getTrustScore() returns NULL metrics for user with insufficient bookings (<3)")
    @Transactional
    void getTrustScoreReturnsNullForInsufficientBookings() {
        TrustScoreResponse resp = trustScoreService.getTrustScore(owner.getId());
        assertThat(resp.getReputationScore()).isNull();
        assertThat(resp.getAverageRating()).isNull();
    }
}
