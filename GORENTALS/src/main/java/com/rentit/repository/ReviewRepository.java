package com.rentit.repository;

import com.rentit.model.Review;
import org.springframework.data.jpa.repository.JpaRepository;
import org.springframework.data.jpa.repository.Query;
import org.springframework.data.repository.query.Param;
import org.springframework.stereotype.Repository;

import java.util.List;
import java.util.UUID;

@Repository
public interface ReviewRepository extends JpaRepository<Review, UUID> {

    List<Review> findByRevieweeId(UUID revieweeId);

    @Query("SELECT r FROM Review r WHERE r.booking.listing.id = :listingId AND r.moderationStatus = 'APPROVED'")
    List<Review> findActiveReviewsByListingId(@Param("listingId") UUID listingId);

    boolean existsByBookingIdAndReviewerId(UUID bookingId, UUID reviewerId);
}
