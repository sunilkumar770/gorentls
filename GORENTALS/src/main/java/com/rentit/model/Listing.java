package com.rentit.model;

import lombok.*;
import org.hibernate.annotations.CreationTimestamp;
import org.hibernate.annotations.UpdateTimestamp;
import org.hibernate.annotations.JdbcTypeCode;
import org.hibernate.type.SqlTypes;

import jakarta.persistence.*;
import java.math.BigDecimal;
import java.time.LocalDateTime;
import java.time.Instant;
import java.util.List;
import java.util.UUID;

import org.hibernate.annotations.SQLDelete;
import org.hibernate.annotations.SQLRestriction;
import com.rentit.model.enums.RentalMode;

@Getter
@Setter
@NoArgsConstructor
@AllArgsConstructor
@Builder
@Entity
@Table(name = "listings")
@SQLDelete(sql = "UPDATE listings SET is_deleted = true, deleted_at = NOW() WHERE id = ?")
@SQLRestriction("is_deleted = false")
public class Listing {
    
    @Id
    @GeneratedValue(strategy = GenerationType.UUID)
    @Column(updatable = false, nullable = false)
    private UUID id;
    
    @ManyToOne
    @JoinColumn(name = "owner_id", nullable = false)
    private User owner;
    
    @Column(nullable = false, length = 255)
    private String title;
    
    @Column(columnDefinition = "TEXT")
    private String description;
    
    @Column(length = 100)
    private String category;
    
    @Column(length = 100)
    private String type;
    
    @Column(name = "price_per_day", nullable = false)
    private BigDecimal pricePerDay;

    @Builder.Default
    @Column(name = "offers_self_drive", nullable = false)
    private Boolean offersSelfDrive = false;

    @Builder.Default
    @Column(name = "offers_with_driver", nullable = false)
    private Boolean offersWithDriver = false;

    @Column(name = "self_drive_price_per_day")
    private BigDecimal selfDrivePricePerDay;

    @Column(name = "with_driver_price_per_day")
    private BigDecimal withDriverPricePerDay;

    @Column(name = "driver_notes", columnDefinition = "TEXT")
    private String driverNotes;
    
    @Column(name = "security_deposit")
    private BigDecimal securityDeposit;
    
    @Column(length = 255)
    private String location;
    
    @Column(length = 100)
    private String city;
    
    @Column(length = 100)
    private String state;
    
    private BigDecimal latitude;
    
    private BigDecimal longitude;

    @Column(name = "map_url", length = 500)
    private String mapUrl;
    
    @Column(name = "formatted_address", columnDefinition = "TEXT")
    private String formattedAddress;

    @Column(name = "place_id", length = 255)
    private String placeId;

    @Column(length = 255)
    private String locality;

    @Column(name = "postal_code", length = 20)
    private String postalCode;

    @Column(name = "door_number", length = 100)
    private String doorNumber;

    @Column(name = "building_name", length = 255)
    private String buildingName;

    @Column(length = 255)
    private String landmark;

    @Column(name = "address_source", length = 50)
    private String addressSource;

    @Builder.Default
    @Column(name = "trust_tier", length = 30)
    private String trustTier = "UNVERIFIED";

    @Column(name = "accuracy_meters")
    private BigDecimal accuracyMeters;

    @Builder.Default
    @Column(name = "is_address_verified")
    private Boolean isAddressVerified = false;

    @Column(name = "address_verified_at")
    private Instant addressVerifiedAt;

    @Column(name = "vehicle_subtype", length = 50)
    private String vehicleSubtype;

    @Column(name = "seating_capacity")
    private Integer seatingCapacity;

    @Builder.Default
    @Column(name = "has_ac")
    private Boolean hasAc = true;

    @Column(name = "driver_option", length = 30)
    private String driverOption;

    @Column(name = "daily_km_limit")
    private Integer dailyKmLimit;

    @Column(name = "extra_km_rate")
    private BigDecimal extraKmRate;

    @Column(name = "fuel_type", length = 30)
    private String fuelType;

    @Column(name = "transmission", length = 30)
    private String transmission;

    @Column(name = "registration_number", length = 50)
    private String registrationNumber;

    @Builder.Default
    @Column(name = "permit_type", length = 50)
    private String permitType = "NOT_APPLICABLE";

    @Column(name = "permit_expiry")
    private Instant permitExpiry;

    @Column(name = "insurance_expiry")
    private Instant insuranceExpiry;

    @Column(name = "fitness_expiry")
    private Instant fitnessExpiry;

    @Builder.Default
    @Column(name = "verification_status", length = 30)
    private String verificationStatus = "PENDING";

    @Column(name = "previous_status", length = 50)
    private String previousStatus;
    
    @JdbcTypeCode(SqlTypes.JSON)
    @Column(columnDefinition = "jsonb")
    private Object specifications;
    
    @JdbcTypeCode(SqlTypes.JSON)
    @Column(columnDefinition = "jsonb")
    private List<String> images;
    
    @Builder.Default
    @Column(name = "is_available")
    private Boolean isAvailable = true;
    
    @Builder.Default
    @Column(name = "is_published")
    private Boolean isPublished = false;

    @Builder.Default
    @Column(name = "is_deleted", nullable = false)
    private Boolean isDeleted = false;

    @Column(name = "deleted_at")
    private Instant deletedAt;

    @Builder.Default
    @Column(name = "total_ratings")
    private BigDecimal totalRatings = BigDecimal.ZERO;
    
    @Builder.Default
    @Column(name = "rating_count")
    private Integer ratingCount = 0;
    
    @CreationTimestamp
    @Column(name = "created_at", updatable = false)
    private LocalDateTime createdAt;
    
    @UpdateTimestamp
    @Column(name = "updated_at")
    private LocalDateTime updatedAt;

    public boolean isCarCategory() {
        if (category == null) return false;
        String cat = category.trim().toLowerCase();
        return "car".equals(cat) || "cars".equals(cat);
    }

    public boolean isVehicleCategory() {
        if (category == null) return false;
        String cat = category.trim().toLowerCase();
        return "cars".equals(cat) || "car".equals(cat)
            || "bikes".equals(cat) || "bike".equals(cat)
            || "vans".equals(cat) || "van".equals(cat)
            || "tempo_travellers".equals(cat) || "tempo_traveller".equals(cat)
            || "mini_buses".equals(cat) || "mini_bus".equals(cat)
            || "buses".equals(cat) || "bus".equals(cat);
    }

    public boolean supportsRentalMode(RentalMode mode) {
        if (mode == null) return false;
        if (!isCarCategory()) return false;
        return switch (mode) {
            case SELF_DRIVE -> Boolean.TRUE.equals(offersSelfDrive);
            case WITH_DRIVER -> Boolean.TRUE.equals(offersWithDriver);
        };
    }

    public BigDecimal getPriceForRentalMode(RentalMode mode) {
        if (!isCarCategory() || mode == null) {
            return pricePerDay;
        }
        if (mode == RentalMode.SELF_DRIVE) {
            return selfDrivePricePerDay != null ? selfDrivePricePerDay : pricePerDay;
        }
        if (mode == RentalMode.WITH_DRIVER) {
            return withDriverPricePerDay != null ? withDriverPricePerDay : pricePerDay;
        }
        return pricePerDay;
    }

    public BigDecimal getMinDisplayPrice() {
        if (!isCarCategory()) {
            return pricePerDay;
        }
        boolean hasSelf = Boolean.TRUE.equals(offersSelfDrive) && selfDrivePricePerDay != null;
        boolean hasDriver = Boolean.TRUE.equals(offersWithDriver) && withDriverPricePerDay != null;
        if (hasSelf && hasDriver) {
            return selfDrivePricePerDay.min(withDriverPricePerDay);
        }
        if (hasSelf) return selfDrivePricePerDay;
        if (hasDriver) return withDriverPricePerDay;
        return pricePerDay;
    }
}
