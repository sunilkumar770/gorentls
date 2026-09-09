package com.rentit.service;

import com.rentit.dto.AvailabilityResponse;
import com.rentit.dto.ListingRequest;
import com.rentit.dto.ListingResponse;
import com.rentit.dto.UserPublicResponse;
import com.rentit.dto.PagedResponse;
import com.rentit.exception.BusinessException;
import com.rentit.model.BlockedDate;
import com.rentit.model.enums.BookingStatus;
import com.rentit.model.Listing;
import com.rentit.model.User;
import com.rentit.model.UserProfile;
import com.rentit.repository.BlockedDateRepository;
import com.rentit.repository.BookingRepository;
import com.rentit.repository.ListingRepository;
import com.rentit.repository.UserRepository;
import com.rentit.util.DtoMapper;
import com.rentit.util.SearchUtils;
import lombok.RequiredArgsConstructor;
import lombok.extern.slf4j.Slf4j;
import org.springframework.data.domain.Page;
import org.springframework.data.domain.PageRequest;
import org.springframework.data.domain.Pageable;
import org.springframework.data.domain.Sort;
import org.springframework.stereotype.Service;
import org.springframework.transaction.annotation.Transactional;

import java.math.BigDecimal;
import java.time.LocalDateTime;
import java.util.EnumSet;
import java.util.List;
import java.util.Set;
import java.util.UUID;

/**
 * BUG-20 FIX: updateListing() enforces the KYC gate on isPublished — owner
 *             cannot re-publish a listing if KYC is not APPROVED.
 * BUG-21 FIX: deleteListing() refuses to delete if any ACTIVE booking exists
 *             (PENDING_PAYMENT, CONFIRMED, IN_USE).
 * BUG-22 FIX: removed the duplicate updateAvailability(UUID, boolean, String)
 *             overload that had inconsistent error types. One method remains.
 */
@Slf4j
@Service
@RequiredArgsConstructor
public class ListingService {

    /** Booking statuses that represent an active, in-flight rental. */
    private static final Set<BookingStatus> ACTIVE_BOOKING_STATUSES = EnumSet.of(
        BookingStatus.PENDING,
        BookingStatus.PENDING_PAYMENT,
        BookingStatus.CONFIRMED,
        BookingStatus.IN_USE
    );

    private final ListingRepository     listingRepository;
    private final UserRepository        userRepository;
    private final BlockedDateRepository blockedDateRepository;
    private final BookingRepository     bookingRepository;

    public PagedResponse<ListingResponse> getAllListings(int page, int size, 
        String city, String category) {
      return getAllListings(page, size, city, category, null);
    }

    public PagedResponse<ListingResponse> getAllListings(int page, int size, 
        String city, String category, String rentalMode) {
      Pageable pageable = PageRequest.of(page, size, Sort.by("createdAt").descending());
      
      // Normalize empty strings to null for the check and fallback search
      String normCity = (city == null || city.isEmpty()) ? null : city;
      String normCategory = (category == null || category.isEmpty()) ? null : category;
      String normMode = (rentalMode == null || rentalMode.isEmpty()) ? null : rentalMode.trim().toUpperCase();

      if (normCity == null && normCategory == null && normMode == null) {
        Page<Listing> listings = listingRepository
          .findByIsPublishedTrueAndIsAvailableTrue(pageable);
        return PagedResponse.fromPage(listings.map(DtoMapper::mapToListingResponse));
      }
      return searchListings(normCity, normCategory, null, null, null, normMode, pageable);
    }

    /**
     * Search listings with filters
     */
    public PagedResponse<ListingResponse> searchListings(String city, String category, String type, 
                                                BigDecimal minPrice, BigDecimal maxPrice, 
                                                Pageable pageable) {
        return searchListings(city, category, type, minPrice, maxPrice, null, pageable);
    }

    public PagedResponse<ListingResponse> searchListings(String city, String category, String type, 
                                                BigDecimal minPrice, BigDecimal maxPrice, 
                                                String rentalMode,
                                                Pageable pageable) {
        // Normalize empty strings to null to ensure they match (cast(:param as string) IS NULL) in JPA query
        String normCity = (city == null || city.isEmpty()) ? null : city;
        String normCategory = (category == null || category.isEmpty()) ? null : category;
        String normType = (type == null || type.isEmpty()) ? null : type;
        String normMode = (rentalMode == null || rentalMode.isEmpty()) ? null : rentalMode.trim().toUpperCase();

        // Optimization: If no filters are provided, use a simpler query to avoid potential null-param evaluation issues
        if (normCity == null && 
            normCategory == null && 
            normType == null && 
            minPrice == null && 
            maxPrice == null &&
            normMode == null) {
            Page<Listing> listings = listingRepository.findByIsPublishedTrueAndIsAvailableTrue(pageable);
            return PagedResponse.fromPage(listings.map(DtoMapper::mapToListingResponse));
        }

        String cityPattern = SearchUtils.likeContents(normCity);
        Page<Listing> listings = listingRepository.searchListings(
            cityPattern, normCategory, normType, minPrice, maxPrice, normMode, pageable);
        return PagedResponse.fromPage(listings.map(DtoMapper::mapToListingResponse));
    }

    /**
     * Get listing by ID
     */
    public ListingResponse getListingById(UUID id) {
        Listing listing = listingRepository.findById(id)
            .orElseThrow(() -> BusinessException.notFound("Listing", id));
        return DtoMapper.mapToListingResponse(listing);
    }

    /**
     * Create a new listing
     */
    @Transactional
    public ListingResponse createListing(ListingRequest request, String userEmail) {
        User owner = userRepository.findByEmail(userEmail)
            .orElseThrow(() -> BusinessException.notFound("User", userEmail));

        if (owner.getUserType() != User.UserType.OWNER) {
            throw BusinessException.forbidden("Only owners can create listings");
        }
        
        // Create new listing
        Listing listing = new Listing();
        listing.setOwner(owner);
        listing.setTitle(request.getTitle());
        listing.setDescription(request.getDescription());
        listing.setCategory(request.getCategory());
        listing.setType(request.getType());
        applyPricingAndRentalModes(listing, request);
        if (request.getSecurityDeposit() != null && listing.getPricePerDay() != null) {
            if (request.getSecurityDeposit().compareTo(listing.getPricePerDay()) >= 0) {
                throw BusinessException.badRequest(
                    "Security deposit must be less than the daily rental price",
                    "INVALID_SECURITY_DEPOSIT"
                );
            }
        }
        listing.setSecurityDeposit(BigDecimal.ZERO); // Frozen for now
        listing.setLocation(request.getLocation());
        listing.setCity(request.getCity());
        listing.setState(request.getState());
        listing.setSpecifications(request.getSpecifications());
        listing.setImages(request.getImages());
        listing.setIsAvailable(request.getIsAvailable()  != null ? request.getIsAvailable()  : Boolean.TRUE);

        // KYC Guard: Force isPublished=false and throw error if explicitly requested true
        boolean isKycApproved = owner.getProfile() != null &&
                                owner.getProfile().getKycStatus() == UserProfile.KYCStatus.APPROVED;

        boolean requestedPublish;
        if (request.getIsPublished() != null) {
            requestedPublish = request.getIsPublished();
            if (requestedPublish && !isKycApproved) {
                throw BusinessException.badRequest(
                    "Your identity verification (KYC) must be APPROVED before you can publish listings. Please complete your profile verification.",
                    "KYC_NOT_APPROVED"
                );
            }
        } else {
            // Default to true if KYC is approved, otherwise force false (draft)
            requestedPublish = isKycApproved;
        }

        listing.setIsPublished(requestedPublish);

        listing.setTotalRatings(BigDecimal.ZERO);
        listing.setRatingCount(0);
        listing.setCreatedAt(LocalDateTime.now());
        listing.setUpdatedAt(LocalDateTime.now());
        
        Listing savedListing = listingRepository.save(listing);
        
        return DtoMapper.mapToListingResponse(savedListing);
    }

    /**
     * Update an existing listing
     */
    /**
     * BUG-20 FIX: KYC gate enforced on update, not just on create.
     * Owner can only set isPublished=true if their KYC is APPROVED.
     */
    @Transactional
    public ListingResponse updateListing(UUID id, ListingRequest request, String userEmail) {
        Listing listing = listingRepository.findById(id)
            .orElseThrow(() -> BusinessException.notFound("Listing", id));

        User user = userRepository.findByEmail(userEmail)
            .orElseThrow(() -> BusinessException.notFound("User", userEmail));

        if (!listing.getOwner().getId().equals(user.getId())) {
            throw BusinessException.forbidden("You are not authorized to update this listing");
        }

        listing.setTitle(request.getTitle());
        listing.setDescription(request.getDescription());
        listing.setCategory(request.getCategory());
        listing.setType(request.getType());
        applyPricingAndRentalModes(listing, request);
        if (request.getSecurityDeposit() != null && listing.getPricePerDay() != null) {
            if (request.getSecurityDeposit().compareTo(listing.getPricePerDay()) >= 0) {
                throw BusinessException.badRequest(
                    "Security deposit must be less than the daily rental price",
                    "INVALID_SECURITY_DEPOSIT"
                );
            }
        }
        listing.setSecurityDeposit(BigDecimal.ZERO); // Frozen for now
        listing.setLocation(request.getLocation());
        listing.setCity(request.getCity());
        listing.setState(request.getState());
        listing.setSpecifications(request.getSpecifications());
        if (request.getImages() != null) {
            listing.setImages(request.getImages());
        }
        if (request.getIsAvailable() != null) listing.setIsAvailable(request.getIsAvailable());
        
        if (request.getIsPublished() != null) {
            boolean isKycApproved = user.getProfile() != null &&
                                    user.getProfile().getKycStatus() == UserProfile.KYCStatus.APPROVED;
            
            if (request.getIsPublished() && !isKycApproved) {
                throw BusinessException.badRequest(
                    "You cannot publish this listing because your identity verification is not APPROVED.",
                    "KYC_NOT_APPROVED"
                );
            }
            listing.setIsPublished(request.getIsPublished());
        }

        listing.setUpdatedAt(LocalDateTime.now());
        return DtoMapper.mapToListingResponse(listingRepository.save(listing));
    }

    @Transactional
    public ListingResponse publishListing(UUID id, String userEmail) {
        Listing listing = listingRepository.findById(id)
            .orElseThrow(() -> BusinessException.notFound("Listing", id));

        User user = userRepository.findByEmail(userEmail)
            .orElseThrow(() -> BusinessException.notFound("User", userEmail));

        if (!listing.getOwner().getId().equals(user.getId())) {
            throw BusinessException.forbidden("You are not authorized to publish this listing");
        }

        // KYC gate: owner cannot publish if KYC is not APPROVED
        boolean kycApproved = user.getProfile() != null
            && user.getProfile().getKycStatus() == UserProfile.KYCStatus.APPROVED;
        if (!kycApproved) {
            throw BusinessException.badRequest(
                "You cannot publish this listing because your identity verification is not APPROVED.",
                "KYC_NOT_APPROVED"
            );
        }

        if (listing.getTitle() == null || listing.getTitle().isEmpty()) {
            throw BusinessException.badRequest("Please add a title before publishing", "MISSING_TITLE");
        }
        if (listing.getPricePerDay() == null || listing.getPricePerDay().compareTo(BigDecimal.ZERO) <= 0) {
            throw BusinessException.badRequest("Please add a valid price before publishing", "INVALID_PRICE");
        }

        listing.setIsPublished(true);
        listing.setUpdatedAt(LocalDateTime.now());
        return DtoMapper.mapToListingResponse(listingRepository.save(listing));
    }

    /**
     * BUG-22 FIX: only ONE updateAvailability method (Boolean parameter).
     * The duplicate primitive-boolean overload with inconsistent error types removed.
     */
    @Transactional
    public ListingResponse updateAvailability(UUID id, Boolean isAvailable, String ownerEmail) {
        if (isAvailable == null) {
            throw BusinessException.badRequest("isAvailable must be true or false", "INVALID_INPUT");
        }
        Listing listing = listingRepository.findByIdWithLock(id)
            .orElseThrow(() -> BusinessException.notFound("Listing", id));

        if (!listing.getOwner().getEmail().equals(ownerEmail)) {
            throw BusinessException.forbidden("You do not own listing " + id);
        }

        listing.setIsAvailable(isAvailable);
        listing.setUpdatedAt(LocalDateTime.now());
        return DtoMapper.mapToListingResponse(listingRepository.save(listing));
    }

    /**
     * Delete a listing
     */
    /**
     * BUG-21 FIX: refuse deletion if any active bookings exist for the listing.
     * Active = PENDING_PAYMENT, CONFIRMED, or IN_USE.
     */
    @Transactional
    public void deleteListing(UUID id, String userEmail) {
        Listing listing = listingRepository.findByIdWithLock(id)
            .orElseThrow(() -> BusinessException.notFound("Listing", id));

        User user = userRepository.findByEmail(userEmail)
            .orElseThrow(() -> BusinessException.notFound("User", userEmail));

        if (!listing.getOwner().getId().equals(user.getId())) {
            throw BusinessException.forbidden("You are not authorized to delete this listing");
        }

        // BUG-21 FIX: block deletion if active bookings exist
        long activeCount = bookingRepository.findByListingId(id, Pageable.unpaged())
            .stream()
            .filter(b -> ACTIVE_BOOKING_STATUSES.contains(b.getBookingStatus()))
            .count();
        if (activeCount > 0) {
            throw BusinessException.conflict(
                "Cannot delete listing with " + activeCount + " active booking(s). "
                + "Cancel all bookings first.",
                "ACTIVE_BOOKINGS_EXIST"
            );
        }

        listingRepository.delete(listing);
        log.info("Listing {} deleted by {}", id, userEmail);
    }

    /**
     * Get listings by owner
     */
    public PagedResponse<ListingResponse> getListingsByOwner(String userEmail, Pageable pageable) {
        User user = userRepository.findByEmail(userEmail)
            .orElseThrow(() -> BusinessException.notFound("User", userEmail));

        if (user.getUserType() != User.UserType.OWNER
            && user.getUserType() != User.UserType.ADMIN) {
            throw BusinessException.forbidden("User is not an owner");
        }

        Page<Listing> listings = listingRepository.findByOwnerId(user.getId(), pageable);
        return PagedResponse.fromPage(listings.map(DtoMapper::mapToListingResponse));
    }

    /**
     * Get published listings by owner
     */
    public PagedResponse<ListingResponse> getPublishedListingsByOwner(String userEmail, Pageable pageable) {
        User user = userRepository.findByEmail(userEmail)
            .orElseThrow(() -> BusinessException.notFound("User", userEmail));
        
        Page<Listing> listings = listingRepository.findByOwnerIdAndIsPublished(user.getId(), true, pageable);
        return PagedResponse.fromPage(listings.map(DtoMapper::mapToListingResponse));
    }

    public PagedResponse<ListingResponse> getDraftListingsByOwner(String userEmail, Pageable pageable) {
        User user = userRepository.findByEmail(userEmail)
            .orElseThrow(() -> BusinessException.notFound("User", userEmail));
        
        Page<Listing> listings = listingRepository.findByOwnerIdAndIsPublished(user.getId(), false, pageable);
        return PagedResponse.fromPage(listings.map(DtoMapper::mapToListingResponse));
    }

    // BUG-22 FIX: duplicate primitive-boolean overload removed.
    // Use updateAvailability(UUID, Boolean, String) above.


    /**
     * Get listings by category
     */
    public PagedResponse<ListingResponse> getListingsByCategory(String category, Pageable pageable) {
        Page<Listing> listings = listingRepository.findByCategoryIgnoreCaseAndIsPublishedTrue(category, pageable);
        return PagedResponse.fromPage(listings.map(DtoMapper::mapToListingResponse));
    }

    /**
     * Get listings by city
     */
    public PagedResponse<ListingResponse> getListingsByCity(String city, Pageable pageable) {
        Page<Listing> listings = listingRepository.findByCityIgnoreCaseAndIsPublishedTrue(city, pageable);
        return PagedResponse.fromPage(listings.map(DtoMapper::mapToListingResponse));
    }

    /**
     * Get listings by type (bike, car, etc.)
     */
    public PagedResponse<ListingResponse> getListingsByType(String type, Pageable pageable) {
        Page<Listing> listings = listingRepository.findByTypeIgnoreCaseAndIsPublishedTrue(type, pageable);
        return PagedResponse.fromPage(listings.map(DtoMapper::mapToListingResponse));
    }

    /**
     * Get featured listings (highest rated)
     */
    public PagedResponse<ListingResponse> getFeaturedListings(Pageable pageable) {
        Page<Listing> listings = listingRepository.findByIsPublishedTrueOrderByTotalRatingsDesc(pageable);
        return PagedResponse.fromPage(listings.map(DtoMapper::mapToListingResponse));
    }

    @Transactional
    public void blockDates(UUID listingId, java.time.LocalDate startDate, java.time.LocalDate endDate, String ownerEmail) {
        Listing listing = listingRepository.findById(listingId)
            .orElseThrow(() -> BusinessException.notFound("Listing", listingId));

        if (!listing.getOwner().getEmail().equals(ownerEmail)) {
            throw BusinessException.forbidden("You do not own this listing");
        }

        BlockedDate blockedDate = new BlockedDate();
        blockedDate.setListing(listing);
        blockedDate.setStartDate(startDate);
        blockedDate.setEndDate(endDate);
        blockedDate.setReason("MANUAL");

        blockedDateRepository.save(blockedDate);
    }

    @Transactional
    public void unblockDates(UUID listingId, UUID blockId, String ownerEmail) {
        Listing listing = listingRepository.findById(listingId)
            .orElseThrow(() -> BusinessException.notFound("Listing", listingId));

        if (!listing.getOwner().getEmail().equals(ownerEmail)) {
            throw BusinessException.forbidden("You do not own this listing");
        }

        BlockedDate blockedDate = blockedDateRepository.findById(blockId)
            .orElseThrow(() -> BusinessException.notFound("Blocked date", blockId));

        if (!blockedDate.getListing().getId().equals(listingId)) {
            throw BusinessException.badRequest("Blocked date does not belong to this listing", "INVALID_BLOCK_ID");
        }

        blockedDateRepository.delete(blockedDate);
    }

    public AvailabilityResponse getAvailability(UUID listingId) {
        // Get manual blocks from blocked_dates table
        List<BlockedDate> manualBlocks = blockedDateRepository.findByListing_Id(listingId);
        
        // Get active bookings (PENDING, PENDING_PAYMENT, CONFIRMED, IN_USE)
        List<com.rentit.model.Booking> activeBookings = bookingRepository.findByListingId(listingId, Pageable.unpaged())
            .stream()
            .filter(b -> {
                if (b.getBookingStatus() == BookingStatus.PENDING_PAYMENT) {
                    LocalDateTime limit = LocalDateTime.now().minusMinutes(15);
                    return b.getCreatedAt() != null && b.getCreatedAt().isAfter(limit);
                }
                return ACTIVE_BOOKING_STATUSES.contains(b.getBookingStatus());
            })
            .collect(java.util.stream.Collectors.toList());
        
        List<AvailabilityResponse.BlockedRange> ranges = new java.util.ArrayList<>();
        
        // Add manual blocks
        ranges.addAll(manualBlocks.stream()
            .map(b -> AvailabilityResponse.BlockedRange.builder()
                .id(b.getId())
                .startDate(b.getStartDate())
                .endDate(b.getEndDate())
                .reason(b.getReason())
                .build())
            .collect(java.util.stream.Collectors.toList()));
        
        // Add booking blocks
        ranges.addAll(activeBookings.stream()
            .map(b -> AvailabilityResponse.BlockedRange.builder()
                .id(null) // Bookings don't have a BlockedDate ID
                .startDate(b.getStartDate())
                .endDate(b.getEndDate())
                .reason("BOOKING")
                .build())
            .collect(java.util.stream.Collectors.toList()));
        
        return AvailabilityResponse.builder()
            .blockedRanges(ranges)
            .build();
    }

    private void applyPricingAndRentalModes(Listing listing, ListingRequest request) {
        String category = request.getCategory();
        boolean isCar = category != null && ("car".equalsIgnoreCase(category.trim()) || "cars".equalsIgnoreCase(category.trim()));

        if (isCar) {
            boolean offersSelf = Boolean.TRUE.equals(request.getOffersSelfDrive());
            boolean offersDriver = Boolean.TRUE.equals(request.getOffersWithDriver());

            if (!offersSelf && !offersDriver) {
                // If neither flag is explicitly set, check if legacy pricePerDay was provided
                if (request.getPricePerDay() != null && request.getPricePerDay().compareTo(BigDecimal.ZERO) > 0) {
                    offersSelf = true;
                    request.setOffersSelfDrive(true);
                    request.setSelfDrivePricePerDay(request.getPricePerDay());
                } else {
                    throw BusinessException.badRequest(
                        "Car listings must support at least one rental mode (Self Drive or With Driver).",
                        "INVALID_RENTAL_MODE"
                    );
                }
            }

            if (offersSelf) {
                if (request.getSelfDrivePricePerDay() == null || request.getSelfDrivePricePerDay().compareTo(BigDecimal.ZERO) <= 0) {
                    throw BusinessException.badRequest(
                        "Self-drive daily price is required and must be greater than zero.",
                        "INVALID_PRICE"
                    );
                }
            } else {
                request.setSelfDrivePricePerDay(null);
            }

            if (offersDriver) {
                if (request.getWithDriverPricePerDay() == null || request.getWithDriverPricePerDay().compareTo(BigDecimal.ZERO) <= 0) {
                    throw BusinessException.badRequest(
                        "With-driver daily price is required and must be greater than zero.",
                        "INVALID_PRICE"
                    );
                }
            } else {
                request.setWithDriverPricePerDay(null);
                request.setDriverNotes(null);
            }

            listing.setOffersSelfDrive(offersSelf);
            listing.setOffersWithDriver(offersDriver);
            listing.setSelfDrivePricePerDay(request.getSelfDrivePricePerDay());
            listing.setWithDriverPricePerDay(request.getWithDriverPricePerDay());
            listing.setDriverNotes(offersDriver ? request.getDriverNotes() : null);

            // Maintain generic pricePerDay backward compatibility (use min enabled mode price)
            BigDecimal effectivePrice;
            if (offersSelf && offersDriver) {
                effectivePrice = request.getSelfDrivePricePerDay().min(request.getWithDriverPricePerDay());
            } else if (offersSelf) {
                effectivePrice = request.getSelfDrivePricePerDay();
            } else {
                effectivePrice = request.getWithDriverPricePerDay();
            }
            listing.setPricePerDay(effectivePrice);
        } else {
            // Non-car listings ignore/clear car-specific fields cleanly
            listing.setOffersSelfDrive(false);
            listing.setOffersWithDriver(false);
            listing.setSelfDrivePricePerDay(null);
            listing.setWithDriverPricePerDay(null);
            listing.setDriverNotes(null);

            if (request.getPricePerDay() == null || request.getPricePerDay().compareTo(BigDecimal.ZERO) <= 0) {
                throw BusinessException.badRequest(
                    "Price per day is required and must be greater than zero.",
                    "INVALID_PRICE"
                );
            }
            listing.setPricePerDay(request.getPricePerDay());
        }
    }
}
