package com.rentit.model;

import lombok.Data;
import org.hibernate.annotations.CreationTimestamp;
import org.hibernate.annotations.UpdateTimestamp;

import jakarta.persistence.*;
import java.time.LocalDate;
import java.time.LocalDateTime;
import java.util.UUID;

@Data
@Entity
@Table(name = "user_profiles")
public class UserProfile {
    
    @Id
    @GeneratedValue(strategy = GenerationType.UUID)
    @Column(updatable = false, nullable = false)
    private UUID id;
    
    @OneToOne
    @JoinColumn(name = "user_id", nullable = false)
    private User user;
    
    @Column(name = "profile_picture")
    private String profilePicture;
    
    @Column(name = "date_of_birth")
    private LocalDate dateOfBirth;
    
    @Column(columnDefinition = "TEXT")
    private String address;
    
    private String city;
    
    private String state;
    
    private String pincode;

    @Column(name = "formatted_address", columnDefinition = "TEXT")
    private String formattedAddress;

    @Column(name = "place_id")
    private String placeId;

    private java.math.BigDecimal latitude;

    private java.math.BigDecimal longitude;

    private String locality;

    @Column(name = "door_number", length = 100)
    private String doorNumber;

    @Column(name = "building_name", length = 255)
    private String buildingName;

    private String landmark;

    @Column(name = "address_source", length = 50)
    private String addressSource = "manual";

    @Column(name = "trust_tier", length = 30)
    private String trustTier = "UNVERIFIED";

    @Column(name = "accuracy_meters")
    private java.math.BigDecimal accuracyMeters;

    @Column(name = "is_address_verified")
    private Boolean isAddressVerified = false;

    @Column(name = "address_verified_at")
    private LocalDateTime addressVerifiedAt;
    
    @Column(name = "kyc_status")
    @Enumerated(EnumType.STRING)
    private KYCStatus kycStatus = KYCStatus.PENDING;

    @Column(name = "kyc_document_type")
    private String kycDocumentType;

    @Column(name = "kyc_document_id")
    private String kycDocumentId;
    
    @Column(name = "kyc_document_url")
    private String kycDocumentUrl;

    @Column(name = "kyc_rejection_reason")
    private String kycRejectionReason;
    
    @CreationTimestamp
    @Column(name = "created_at", updatable = false)
    private LocalDateTime createdAt;
    
    @UpdateTimestamp
    @Column(name = "updated_at")
    private LocalDateTime updatedAt;
    
    public enum KYCStatus {
        PENDING, SUBMITTED, APPROVED, REJECTED
    }

	public UUID getId() {
		return id;
	}

	public void setId(UUID id) {
		this.id = id;
	}

	public User getUser() {
		return user;
	}

	public void setUser(User user) {
		this.user = user;
	}

	public String getProfilePicture() {
		return profilePicture;
	}

	public void setProfilePicture(String profilePicture) {
		this.profilePicture = profilePicture;
	}

	public LocalDate getDateOfBirth() {
		return dateOfBirth;
	}

	public void setDateOfBirth(LocalDate dateOfBirth) {
		this.dateOfBirth = dateOfBirth;
	}

	public String getAddress() {
		return address;
	}

	public void setAddress(String address) {
		this.address = address;
	}

	public String getCity() {
		return city;
	}

	public void setCity(String city) {
		this.city = city;
	}

	public String getState() {
		return state;
	}

	public void setState(String state) {
		this.state = state;
	}

	public String getPincode() {
		return pincode;
	}

	public void setPincode(String pincode) {
		this.pincode = pincode;
	}

	public KYCStatus getKycStatus() {
		return kycStatus;
	}

	public void setKycStatus(KYCStatus kycStatus) {
		this.kycStatus = kycStatus;
	}

	public String getKycDocumentType() {
		return kycDocumentType;
	}

	public void setKycDocumentType(String kycDocumentType) {
		this.kycDocumentType = kycDocumentType;
	}

	public String getKycDocumentId() {
		return kycDocumentId;
	}

	public void setKycDocumentId(String kycDocumentId) {
		this.kycDocumentId = kycDocumentId;
	}

	public String getKycDocumentUrl() {
		return kycDocumentUrl;
	}

	public void setKycDocumentUrl(String kycDocumentUrl) {
		this.kycDocumentUrl = kycDocumentUrl;
	}

	public String getKycRejectionReason() {
		return kycRejectionReason;
	}

	public void setKycRejectionReason(String kycRejectionReason) {
		this.kycRejectionReason = kycRejectionReason;
	}

	public LocalDateTime getCreatedAt() {
		return createdAt;
	}

	public void setCreatedAt(LocalDateTime createdAt) {
		this.createdAt = createdAt;
	}

	public LocalDateTime getUpdatedAt() {
		return updatedAt;
	}

	public void setUpdatedAt(LocalDateTime updatedAt) {
		this.updatedAt = updatedAt;
	}
}
