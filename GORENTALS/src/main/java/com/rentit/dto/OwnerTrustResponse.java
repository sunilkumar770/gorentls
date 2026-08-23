package com.rentit.dto;

import java.util.UUID;

public class OwnerTrustResponse {
    private boolean kycVerified;
    private double onTimeReturnRate;
    private double completionRate;
    private Double avgRating;
    private int totalCompletedRentals;

    public OwnerTrustResponse() {}

    public OwnerTrustResponse(boolean kycVerified, double onTimeReturnRate,
                               double completionRate, Double avgRating,
                               int totalCompletedRentals) {
        this.kycVerified = kycVerified;
        this.onTimeReturnRate = onTimeReturnRate;
        this.completionRate = completionRate;
        this.avgRating = avgRating;
        this.totalCompletedRentals = totalCompletedRentals;
    }

    public boolean isKycVerified() { return kycVerified; }
    public void setKycVerified(boolean kycVerified) { this.kycVerified = kycVerified; }

    public double getOnTimeReturnRate() { return onTimeReturnRate; }
    public void setOnTimeReturnRate(double onTimeReturnRate) { this.onTimeReturnRate = onTimeReturnRate; }

    public double getCompletionRate() { return completionRate; }
    public void setCompletionRate(double completionRate) { this.completionRate = completionRate; }

    public Double getAvgRating() { return avgRating; }
    public void setAvgRating(Double avgRating) { this.avgRating = avgRating; }

    public int getTotalCompletedRentals() { return totalCompletedRentals; }
    public void setTotalCompletedRentals(int totalCompletedRentals) { this.totalCompletedRentals = totalCompletedRentals; }
}
