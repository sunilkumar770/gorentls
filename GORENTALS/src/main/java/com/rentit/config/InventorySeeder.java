package com.rentit.config;

import com.rentit.model.Listing;
import com.rentit.model.User;
import com.rentit.repository.ListingRepository;
import com.rentit.repository.UserRepository;
import org.springframework.beans.factory.annotation.Autowired;
import org.springframework.beans.factory.annotation.Value;
import org.springframework.boot.CommandLineRunner;
import org.springframework.context.annotation.Profile;
import org.springframework.stereotype.Component;
import org.springframework.transaction.annotation.Transactional;

import java.math.BigDecimal;
import java.time.LocalDateTime;
import java.util.Arrays;

@Component
@Profile("!prod")
public class InventorySeeder implements CommandLineRunner {

    @Autowired
    private ListingRepository listingRepository;

    @Autowired
    private UserRepository userRepository;

    @Value("${app.admin.email}")
    private String adminEmail;

    @Override
    @Transactional
    public void run(String... args) throws Exception {
        // Ensure we have an admin user to attach these listings to
        User owner = userRepository.findByEmail(adminEmail).orElse(null);
        if (owner == null) {
            System.err.println("[InventorySeeder] Admin user not found: " + adminEmail);
            return;
        }

        seedVehicleListing(owner, "Maruti Suzuki Ertiga Tour MUV", "cars", "MUV", "2800", "5000",
                "Hi-Tech City, Hyderabad", "Hyderabad", 7, true, "both", "CNG",
                "https://images.unsplash.com/photo-1549399542-7e3f8b79c341?auto=format&fit=crop&q=80");

        seedVehicleListing(owner, "Toyota Innova Crysta Luxury", "cars", "SUV", "4500", "0",
                "Jubilee Hills, Hyderabad", "Hyderabad", 7, true, "with_driver", "DIESEL",
                "https://images.unsplash.com/photo-1541899481282-d53bffe3c35d?auto=format&fit=crop&q=80");

        seedVehicleListing(owner, "Force Tempo Traveller 12-Seater AC Maharaja", "tempo_travellers", "Tempo Traveller", "5500", "0",
                "Madhapur, Hyderabad", "Hyderabad", 12, true, "with_driver", "DIESEL",
                "https://images.unsplash.com/photo-1544620347-c4fd4a3d5957?auto=format&fit=crop&q=80");

        seedVehicleListing(owner, "Force Tempo Traveller 17-Seater Luxury Coach", "tempo_travellers", "Tempo Traveller", "7000", "0",
                "Banjara Hills, Hyderabad", "Hyderabad", 17, true, "with_driver", "DIESEL",
                "https://images.unsplash.com/photo-1570125909232-eb263c188f7e?auto=format&fit=crop&q=80");

        seedVehicleListing(owner, "Tata Winger 9-Seater Executive Travel Van", "vans", "Van", "3800", "5000",
                "Kukatpally, Hyderabad", "Hyderabad", 9, true, "both", "DIESEL",
                "https://images.unsplash.com/photo-1559297434-fae8a1916a79?auto=format&fit=crop&q=80");

        seedVehicleListing(owner, "BharatBenz 36-Seater AC Tourist Coach", "buses", "Coach", "12000", "0",
                "Gachibowli, Hyderabad", "Hyderabad", 36, true, "with_driver", "DIESEL",
                "https://images.unsplash.com/photo-1544620347-c4fd4a3d5957?auto=format&fit=crop&q=80");

        seedVehicleListing(owner, "Royal Enfield Himalayan 450 Touring Bike", "bikes", "Tourer", "1400", "3000",
                "Secunderabad, Hyderabad", "Hyderabad", 2, false, "self_drive", "PETROL",
                "https://images.unsplash.com/photo-1558981403-c5f9899a28bc?auto=format&fit=crop&q=80");
    }

    private void seedVehicleListing(User owner, String title, String category, String type, String price, String deposit,
                                    String location, String city, int seats, boolean hasAc, String driverOption, String fuelType,
                                    String imageUrl) {
        if (listingRepository.existsByTitle(title)) {
            return;
        }

        Listing l = new Listing();
        l.setOwner(owner);
        l.setTitle(title);
        l.setDescription("Commercial travel fleet " + title + " available for group tours, airport charters, and tourist travel. Fully verified with commercial permit.");
        l.setCategory(category);
        l.setType(type);
        l.setVehicleSubtype(type);
        l.setSeatingCapacity(seats);
        l.setHasAc(hasAc);
        l.setDriverOption(driverOption);
        l.setFuelType(fuelType);
        l.setDailyKmLimit(300);
        l.setExtraKmRate(new BigDecimal("15.00"));
        l.setVerificationStatus("VERIFIED");
        l.setPermitType("with_driver".equals(driverOption) ? "ALL_INDIA_TOURIST_PERMIT" : "RENT_A_CAB");
        l.setPricePerDay(new BigDecimal(price));
        l.setSecurityDeposit(new BigDecimal(deposit));
        l.setLocation(location);
        l.setCity(city);
        l.setState("Telangana");
        l.setImages(Arrays.asList(imageUrl));
        l.setIsAvailable(true);
        l.setIsPublished(true);
        l.setCreatedAt(LocalDateTime.now());
        l.setUpdatedAt(LocalDateTime.now());
        listingRepository.save(l);
    }
}
