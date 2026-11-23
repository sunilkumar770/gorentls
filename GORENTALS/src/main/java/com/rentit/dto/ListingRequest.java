package com.rentit.dto;

import lombok.Data;
import jakarta.validation.constraints.NotBlank;
import jakarta.validation.constraints.NotNull;
import jakarta.validation.constraints.Positive;
import java.math.BigDecimal;
import java.util.List;

@Data
public class ListingRequest {
    @NotBlank(message = "Title is required")
    private String title;
    
    private String description;
    
    @NotBlank(message = "Category is required")
    private String category;
    
    @NotBlank(message = "Type is required")
    private String type;
    
    private BigDecimal pricePerDay;

    private Boolean offersSelfDrive;

    private Boolean offersWithDriver;

    private BigDecimal selfDrivePricePerDay;

    private BigDecimal withDriverPricePerDay;

    private String driverNotes;
    
    private BigDecimal securityDeposit;
    
    private String location;
    
    private String city;
    
    private String state;
    
    private Object specifications;
    
    private List<String> images;
    
    private Boolean isAvailable;
    
    private Boolean isPublished;

    private String vehicleSubtype;

    private Integer seatingCapacity;

    private Boolean hasAc;

    private String driverOption;

    private Integer dailyKmLimit;

    private BigDecimal extraKmRate;

    private String fuelType;

    private String transmission;

    private String registrationNumber;

    private String permitType;

    private String verificationStatus;

	public String getTitle() {
		return title;
	}

	public void setTitle(String title) {
		this.title = title;
	}

	public String getDescription() {
		return description;
	}

	public void setDescription(String description) {
		this.description = description;
	}

	public String getCategory() {
		return category;
	}

	public void setCategory(String category) {
		this.category = category;
	}

	public String getType() {
		return type;
	}

	public void setType(String type) {
		this.type = type;
	}

	public BigDecimal getPricePerDay() {
		return pricePerDay;
	}

	public void setPricePerDay(BigDecimal pricePerDay) {
		this.pricePerDay = pricePerDay;
	}

	public BigDecimal getSecurityDeposit() {
		return securityDeposit;
	}

	public void setSecurityDeposit(BigDecimal securityDeposit) {
		this.securityDeposit = securityDeposit;
	}

	public String getLocation() {
		return location;
	}

	public void setLocation(String location) {
		this.location = location;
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

	public Object getSpecifications() {
		return specifications;
	}

	public void setSpecifications(Object specifications) {
		this.specifications = specifications;
	}

	public List<String> getImages() {
		return images;
	}

	public void setImages(List<String> images) {
		this.images = images;
	}

	public Boolean getIsAvailable() {
		return isAvailable;
	}

	public void setIsAvailable(Boolean isAvailable) {
		this.isAvailable = isAvailable;
	}

	public Boolean getIsPublished() {
		return isPublished;
	}

	public void setIsPublished(Boolean isPublished) {
		this.isPublished = isPublished;
	}

	public Boolean getOffersSelfDrive() {
		return offersSelfDrive;
	}

	public void setOffersSelfDrive(Boolean offersSelfDrive) {
		this.offersSelfDrive = offersSelfDrive;
	}

	public Boolean getOffersWithDriver() {
		return offersWithDriver;
	}

	public void setOffersWithDriver(Boolean offersWithDriver) {
		this.offersWithDriver = offersWithDriver;
	}

	public BigDecimal getSelfDrivePricePerDay() {
		return selfDrivePricePerDay;
	}

	public void setSelfDrivePricePerDay(BigDecimal selfDrivePricePerDay) {
		this.selfDrivePricePerDay = selfDrivePricePerDay;
	}

	public BigDecimal getWithDriverPricePerDay() {
		return withDriverPricePerDay;
	}

	public void setWithDriverPricePerDay(BigDecimal withDriverPricePerDay) {
		this.withDriverPricePerDay = withDriverPricePerDay;
	}

	public String getDriverNotes() {
		return driverNotes;
	}

	public void setDriverNotes(String driverNotes) {
		this.driverNotes = driverNotes;
	}
}
