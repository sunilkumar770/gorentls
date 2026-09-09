package com.rentit.model.enums;

public enum RentalMode {
    SELF_DRIVE,
    WITH_DRIVER;

    public static RentalMode fromString(String value) {
        if (value == null || value.trim().isEmpty()) {
            return null;
        }
        try {
            return RentalMode.valueOf(value.trim().toUpperCase());
        } catch (IllegalArgumentException e) {
            return null;
        }
    }
}
