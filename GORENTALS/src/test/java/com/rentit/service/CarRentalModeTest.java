package com.rentit.service;

import com.rentit.dto.BookingRequest;
import com.rentit.dto.BookingResponse;
import com.rentit.dto.ListingRequest;
import com.rentit.dto.ListingResponse;
import com.rentit.exception.BusinessException;
import com.rentit.model.BookingIntent;
import com.rentit.model.Listing;
import com.rentit.model.User;
import com.rentit.model.UserProfile;
import com.rentit.model.enums.RentalMode;
import com.rentit.pricing.PricingCalculator;
import com.rentit.repository.BlockedDateRepository;
import com.rentit.repository.BookingIntentRepository;
import com.rentit.repository.BookingRepository;
import com.rentit.repository.ListingRepository;
import com.rentit.repository.UserRepository;
import org.junit.jupiter.api.BeforeEach;
import org.junit.jupiter.api.DisplayName;
import org.junit.jupiter.api.Test;
import org.junit.jupiter.api.extension.ExtendWith;
import org.mockito.InjectMocks;
import org.mockito.Mock;
import org.mockito.junit.jupiter.MockitoExtension;
import org.mockito.junit.jupiter.MockitoSettings;
import org.mockito.quality.Strictness;

import java.math.BigDecimal;
import java.time.Instant;
import java.time.LocalDate;
import java.util.Optional;
import java.util.UUID;

import static org.junit.jupiter.api.Assertions.*;
import static org.mockito.ArgumentMatchers.any;
import static org.mockito.Mockito.*;

@ExtendWith(MockitoExtension.class)
@MockitoSettings(strictness = Strictness.LENIENT)
public class CarRentalModeTest {

    @Mock private ListingRepository listingRepository;
    @Mock private UserRepository userRepository;
    @Mock private BlockedDateRepository blockedDateRepository;
    @Mock private BookingRepository bookingRepository;
    @Mock private BookingIntentRepository bookingIntentRepository;
    @Mock private NotificationService notificationService;
    @Mock private BookingEscrowService escrowService;
    @Mock private RazorpayIntegrationService razorpayService;
    @Mock private BookingLifecycleManager lifecycleManager;

    @InjectMocks private ListingService listingService;
    @InjectMocks private BookingService bookingService;

    private User owner;
    private User renter;

    @BeforeEach
    void setUp() {
        owner = new User();
        owner.setId(UUID.randomUUID());
        owner.setEmail("owner@test.com");
        owner.setUserType(User.UserType.OWNER);
        UserProfile ownerProfile = new UserProfile();
        ownerProfile.setKycStatus(UserProfile.KYCStatus.APPROVED);
        owner.setProfile(ownerProfile);

        renter = new User();
        renter.setId(UUID.randomUUID());
        renter.setEmail("renter@test.com");
        renter.setUserType(User.UserType.RENTER);

        when(userRepository.findByEmail("owner@test.com")).thenReturn(Optional.of(owner));
        when(userRepository.findByEmail("renter@test.com")).thenReturn(Optional.of(renter));
        when(listingRepository.save(any(Listing.class))).thenAnswer(invocation -> {
            Listing l = invocation.getArgument(0);
            if (l.getId() == null) l.setId(UUID.randomUUID());
            return l;
        });
    }

    @Test
    @DisplayName("Create car listing with self-drive only succeeds")
    void createCarListingSelfDriveOnly() {
        ListingRequest req = new ListingRequest();
        req.setTitle("Hyundai Creta");
        req.setCategory("cars");
        req.setType("SUV");
        req.setOffersSelfDrive(true);
        req.setOffersWithDriver(false);
        req.setSelfDrivePricePerDay(new BigDecimal("3500.00"));

        ListingResponse resp = listingService.createListing(req, "owner@test.com");
        assertNotNull(resp);
        assertTrue(resp.getOffersSelfDrive());
        assertFalse(resp.getOffersWithDriver());
        assertEquals(new BigDecimal("3500.00"), resp.getSelfDrivePricePerDay());
        assertEquals(new BigDecimal("3500.00"), resp.getPricePerDay());
    }

    @Test
    @DisplayName("Create car listing with with-driver only succeeds")
    void createCarListingWithDriverOnly() {
        ListingRequest req = new ListingRequest();
        req.setTitle("Toyota Innova Crysta");
        req.setCategory("cars");
        req.setType("MUV");
        req.setOffersSelfDrive(false);
        req.setOffersWithDriver(true);
        req.setWithDriverPricePerDay(new BigDecimal("5000.00"));
        req.setDriverNotes("Uniformed chauffeur, 8hr duty limit");

        ListingResponse resp = listingService.createListing(req, "owner@test.com");
        assertNotNull(resp);
        assertFalse(resp.getOffersSelfDrive());
        assertTrue(resp.getOffersWithDriver());
        assertEquals(new BigDecimal("5000.00"), resp.getWithDriverPricePerDay());
        assertEquals(new BigDecimal("5000.00"), resp.getPricePerDay());
        assertEquals("Uniformed chauffeur, 8hr duty limit", resp.getDriverNotes());
    }

    @Test
    @DisplayName("Create car listing with both modes succeeds and pricePerDay uses min")
    void createCarListingBothModes() {
        ListingRequest req = new ListingRequest();
        req.setTitle("Mahindra XUV700");
        req.setCategory("cars");
        req.setType("SUV");
        req.setOffersSelfDrive(true);
        req.setOffersWithDriver(true);
        req.setSelfDrivePricePerDay(new BigDecimal("4500.00"));
        req.setWithDriverPricePerDay(new BigDecimal("6000.00"));

        ListingResponse resp = listingService.createListing(req, "owner@test.com");
        assertNotNull(resp);
        assertTrue(resp.getOffersSelfDrive());
        assertTrue(resp.getOffersWithDriver());
        assertEquals(new BigDecimal("4500.00"), resp.getSelfDrivePricePerDay());
        assertEquals(new BigDecimal("6000.00"), resp.getWithDriverPricePerDay());
        assertEquals(new BigDecimal("4500.00"), resp.getPricePerDay());
    }

    @Test
    @DisplayName("Create car listing with neither mode enabled throws BusinessException")
    void createCarListingNeitherModeThrows() {
        ListingRequest req = new ListingRequest();
        req.setTitle("Empty Modes Car");
        req.setCategory("cars");
        req.setType("Sedan");
        req.setOffersSelfDrive(false);
        req.setOffersWithDriver(false);

        BusinessException ex = assertThrows(BusinessException.class, () ->
            listingService.createListing(req, "owner@test.com"));
        assertEquals("INVALID_RENTAL_MODE", ex.getErrorCode());
    }

    @Test
    @DisplayName("Create car listing with self-drive enabled but missing price throws")
    void createCarListingMissingSelfDrivePriceThrows() {
        ListingRequest req = new ListingRequest();
        req.setTitle("Car Missing Price");
        req.setCategory("cars");
        req.setType("Sedan");
        req.setOffersSelfDrive(true);
        req.setSelfDrivePricePerDay(null);

        BusinessException ex = assertThrows(BusinessException.class, () ->
            listingService.createListing(req, "owner@test.com"));
        assertEquals("INVALID_PRICE", ex.getErrorCode());
    }

    @Test
    @DisplayName("Create car listing with with-driver enabled but zero price throws")
    void createCarListingZeroWithDriverPriceThrows() {
        ListingRequest req = new ListingRequest();
        req.setTitle("Car Zero Price");
        req.setCategory("cars");
        req.setType("Sedan");
        req.setOffersWithDriver(true);
        req.setWithDriverPricePerDay(BigDecimal.ZERO);

        BusinessException ex = assertThrows(BusinessException.class, () ->
            listingService.createListing(req, "owner@test.com"));
        assertEquals("INVALID_PRICE", ex.getErrorCode());
    }

    @Test
    @DisplayName("Non-car listing ignores car rental mode fields and requires pricePerDay")
    void nonCarListingIgnoresCarFields() {
        ListingRequest req = new ListingRequest();
        req.setTitle("Sony A7 IV Camera");
        req.setCategory("cameras");
        req.setType("Mirrorless");
        req.setPricePerDay(new BigDecimal("1500.00"));
        req.setOffersSelfDrive(true); // Should be cleared
        req.setSelfDrivePricePerDay(new BigDecimal("9999.00"));

        ListingResponse resp = listingService.createListing(req, "owner@test.com");
        assertNotNull(resp);
        assertFalse(resp.getOffersSelfDrive());
        assertFalse(resp.getOffersWithDriver());
        assertNull(resp.getSelfDrivePricePerDay());
        assertEquals(new BigDecimal("1500.00"), resp.getPricePerDay());
    }

    @Test
    @DisplayName("Listing entity helper methods work as expected")
    void listingHelperMethods() {
        Listing car = new Listing();
        car.setCategory("cars");
        car.setOffersSelfDrive(true);
        car.setOffersWithDriver(true);
        car.setSelfDrivePricePerDay(new BigDecimal("3000.00"));
        car.setWithDriverPricePerDay(new BigDecimal("4500.00"));
        car.setPricePerDay(new BigDecimal("3000.00"));

        assertTrue(car.isCarCategory());
        assertTrue(car.supportsRentalMode(RentalMode.SELF_DRIVE));
        assertTrue(car.supportsRentalMode(RentalMode.WITH_DRIVER));
        assertEquals(new BigDecimal("3000.00"), car.getPriceForRentalMode(RentalMode.SELF_DRIVE));
        assertEquals(new BigDecimal("4500.00"), car.getPriceForRentalMode(RentalMode.WITH_DRIVER));
        assertEquals(new BigDecimal("3000.00"), car.getMinDisplayPrice());

        Listing bike = new Listing();
        bike.setCategory("bikes");
        bike.setPricePerDay(new BigDecimal("500.00"));
        assertFalse(bike.isCarCategory());
        assertFalse(bike.supportsRentalMode(RentalMode.SELF_DRIVE));
        assertEquals(new BigDecimal("500.00"), bike.getPriceForRentalMode(RentalMode.SELF_DRIVE));
    }

    @Test
    @DisplayName("Booking car listing requires rentalMode")
    void bookingCarRequiresRentalMode() {
        UUID listingId = UUID.randomUUID();
        Listing car = new Listing();
        car.setId(listingId);
        car.setCategory("cars");
        car.setTitle("Toyota Fortuner");
        car.setOwner(owner);
        car.setIsAvailable(true);
        car.setIsPublished(true);
        car.setOffersSelfDrive(true);
        car.setSelfDrivePricePerDay(new BigDecimal("6000.00"));
        car.setPricePerDay(new BigDecimal("6000.00"));

        when(listingRepository.findByIdWithLock(listingId)).thenReturn(Optional.of(car));

        BookingRequest req = new BookingRequest();
        req.setListingId(listingId);
        req.setStartDate(LocalDate.now().plusDays(2));
        req.setEndDate(LocalDate.now().plusDays(5));
        req.setQuoteId(UUID.randomUUID());
        req.setRentalMode(null); // Missing mode

        BookingIntent intent = new BookingIntent();
        intent.setId(req.getQuoteId());
        intent.setRenterId(renter.getId());
        intent.setListingId(listingId);
        intent.setStartDate(req.getStartDate());
        intent.setEndDate(req.getEndDate());
        intent.setTotalDays(3);
        intent.setRentalAmount(new BigDecimal("18000.00"));
        intent.setSecurityDeposit(BigDecimal.ZERO);
        intent.setAdvancePct(new BigDecimal("0.30"));
        intent.setCreatedAt(Instant.now());
        intent.setRentalMode(null);

        when(bookingIntentRepository.findByIdAndRenterId(eq(req.getQuoteId()), eq(renter.getId())))
            .thenReturn(Optional.of(intent));

        BusinessException ex = assertThrows(BusinessException.class, () ->
            bookingService.createBooking(req, "renter@test.com"));
        assertEquals("RENTAL_MODE_REQUIRED", ex.getErrorCode());
    }

    @Test
    @DisplayName("Booking car listing with unsupported mode throws UNSUPPORTED_RENTAL_MODE")
    void bookingCarUnsupportedModeThrows() {
        UUID listingId = UUID.randomUUID();
        Listing car = new Listing();
        car.setId(listingId);
        car.setCategory("cars");
        car.setTitle("Mahindra Thar");
        car.setOwner(owner);
        car.setIsAvailable(true);
        car.setIsPublished(true);
        car.setOffersSelfDrive(true);
        car.setOffersWithDriver(false); // Does NOT offer with-driver
        car.setSelfDrivePricePerDay(new BigDecimal("4000.00"));
        car.setPricePerDay(new BigDecimal("4000.00"));

        when(listingRepository.findByIdWithLock(listingId)).thenReturn(Optional.of(car));

        BookingRequest req = new BookingRequest();
        req.setListingId(listingId);
        req.setStartDate(LocalDate.now().plusDays(2));
        req.setEndDate(LocalDate.now().plusDays(5));
        req.setQuoteId(UUID.randomUUID());
        req.setRentalMode(RentalMode.WITH_DRIVER); // Requesting unsupported mode

        BookingIntent intent = new BookingIntent();
        intent.setId(req.getQuoteId());
        intent.setRenterId(renter.getId());
        intent.setListingId(listingId);
        intent.setStartDate(req.getStartDate());
        intent.setEndDate(req.getEndDate());
        intent.setTotalDays(3);
        intent.setCreatedAt(Instant.now());

        when(bookingIntentRepository.findByIdAndRenterId(eq(req.getQuoteId()), eq(renter.getId())))
            .thenReturn(Optional.of(intent));

        BusinessException ex = assertThrows(BusinessException.class, () ->
            bookingService.createBooking(req, "renter@test.com"));
        assertEquals("UNSUPPORTED_RENTAL_MODE", ex.getErrorCode());
    }

    @Test
    @DisplayName("Booking car listing with valid WITH_DRIVER derives price correctly")
    void bookingCarWithDriverDerivesPrice() {
        UUID listingId = UUID.randomUUID();
        Listing car = new Listing();
        car.setId(listingId);
        car.setCategory("cars");
        car.setTitle("Toyota Innova Crysta");
        car.setOwner(owner);
        car.setIsAvailable(true);
        car.setIsPublished(true);
        car.setOffersSelfDrive(true);
        car.setOffersWithDriver(true);
        car.setSelfDrivePricePerDay(new BigDecimal("3500.00"));
        car.setWithDriverPricePerDay(new BigDecimal("5000.00"));
        car.setPricePerDay(new BigDecimal("3500.00"));

        when(listingRepository.findByIdWithLock(listingId)).thenReturn(Optional.of(car));

        LocalDate start = LocalDate.now().plusDays(3);
        LocalDate end = LocalDate.now().plusDays(5); // 2 days
        long totalDays = 2;
        BigDecimal dailyPrice = new BigDecimal("5000.00");
        PricingCalculator.Phase1Quote quote = PricingCalculator.quote(dailyPrice, totalDays, BigDecimal.ZERO, new BigDecimal("0.30"));

        BookingRequest req = new BookingRequest();
        req.setListingId(listingId);
        req.setStartDate(start);
        req.setEndDate(end);
        req.setQuoteId(UUID.randomUUID());
        req.setRentalMode(RentalMode.WITH_DRIVER);

        BookingIntent intent = new BookingIntent();
        intent.setId(req.getQuoteId());
        intent.setRenterId(renter.getId());
        intent.setListingId(listingId);
        intent.setStartDate(start);
        intent.setEndDate(end);
        intent.setTotalDays((int) totalDays);
        intent.setRentalAmount(quote.base());
        intent.setSecurityDeposit(quote.deposit());
        intent.setTotalAmount(quote.totalAmount());
        intent.setAdvancePct(new BigDecimal("0.30"));
        intent.setRentalMode(RentalMode.WITH_DRIVER.name());
        intent.setCreatedAt(Instant.now());

        when(bookingIntentRepository.findByIdAndRenterId(eq(req.getQuoteId()), eq(renter.getId())))
            .thenReturn(Optional.of(intent));
        when(bookingRepository.save(any(com.rentit.model.Booking.class))).thenAnswer(i -> {
            com.rentit.model.Booking b = i.getArgument(0);
            b.setId(UUID.randomUUID());
            return b;
        });

        BookingResponse resp = bookingService.createBooking(req, "renter@test.com");
        assertNotNull(resp);
        assertEquals(RentalMode.WITH_DRIVER, resp.getRentalMode());
        assertEquals(quote.base(), resp.getRentalAmount()); // 2 days * 5000 = 10000
        assertEquals(new BigDecimal("10000.00"), resp.getRentalAmount());
        assertEquals(quote.totalAmount(), resp.getTotalAmount());
    }

    @Test
    @DisplayName("Booking car with mismatched quote rentalMode throws QUOTE_MODE_MISMATCH")
    void bookingCarQuoteModeMismatchThrows() {
        UUID listingId = UUID.randomUUID();
        Listing car = new Listing();
        car.setId(listingId);
        car.setCategory("cars");
        car.setTitle("Toyota Innova Crysta");
        car.setOwner(owner);
        car.setIsAvailable(true);
        car.setIsPublished(true);
        car.setOffersSelfDrive(true);
        car.setOffersWithDriver(true);
        car.setSelfDrivePricePerDay(new BigDecimal("3500.00"));
        car.setWithDriverPricePerDay(new BigDecimal("5000.00"));
        car.setPricePerDay(new BigDecimal("3500.00"));

        when(listingRepository.findByIdWithLock(listingId)).thenReturn(Optional.of(car));

        LocalDate start = LocalDate.now().plusDays(3);
        LocalDate end = LocalDate.now().plusDays(5);

        BookingRequest req = new BookingRequest();
        req.setListingId(listingId);
        req.setStartDate(start);
        req.setEndDate(end);
        req.setQuoteId(UUID.randomUUID());
        req.setRentalMode(RentalMode.WITH_DRIVER);

        BookingIntent intent = new BookingIntent();
        intent.setId(req.getQuoteId());
        intent.setRenterId(renter.getId());
        intent.setListingId(listingId);
        intent.setStartDate(start);
        intent.setEndDate(end);
        intent.setTotalDays(2);
        intent.setCreatedAt(Instant.now());
        intent.setRentalMode(RentalMode.SELF_DRIVE.name()); // Quote was calculated for SELF_DRIVE

        when(bookingIntentRepository.findByIdAndRenterId(eq(req.getQuoteId()), eq(renter.getId())))
            .thenReturn(Optional.of(intent));

        BusinessException ex = assertThrows(BusinessException.class, () ->
            bookingService.createBooking(req, "renter@test.com"));
        assertEquals("QUOTE_MODE_MISMATCH", ex.getErrorCode());
    }
}
