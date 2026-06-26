package com.rentit.repository;

import com.rentit.model.BookingIntent;
import org.springframework.data.jpa.repository.JpaRepository;
import java.util.UUID;
import java.util.Optional;

public interface BookingIntentRepository extends JpaRepository<BookingIntent, UUID> {
    Optional<BookingIntent> findByIdAndRenterId(UUID id, UUID renterId);
}
