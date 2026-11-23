import { describe, it, expect } from 'vitest';
import { vehicleListingSchema } from '@/lib/validations/vehicleListing';

describe('Vehicle Listing Validation Schema', () => {
  const validBasePayload = {
    title: 'Maruti Suzuki Ertiga 7-Seater',
    description: 'Commercial travel MUV in excellent condition with AC and verified tourist permit.',
    category: 'cars' as const,
    vehicle_subtype: 'MUV',
    seating_capacity: 7,
    has_ac: true,
    driver_option: 'both' as const,
    daily_km_limit: 300,
    extra_km_rate: 15,
    fuel_type: 'CNG' as const,
    transmission: 'MANUAL' as const,
    registration_number: 'TS09UB1234',
    permit_type: 'RENT_A_CAB' as const,
    price_per_day: 2800,
    security_deposit: 5000,
    location: 'Hi-Tech City',
    city: 'Hyderabad',
    images: ['https://images.unsplash.com/photo-1549399542-7e3f8b79c341?auto=format&fit=crop&q=80'],
  };

  it('validates a valid commercial car listing successfully', () => {
    const result = vehicleListingSchema.safeParse(validBasePayload);
    expect(result.success).toBe(true);
  });

  it('validates a valid tempo traveller with with_driver option', () => {
    const payload = {
      ...validBasePayload,
      title: 'Force Tempo Traveller 17-Seater Luxury',
      category: 'tempo_travellers' as const,
      vehicle_subtype: 'Tempo Traveller',
      seating_capacity: 17,
      driver_option: 'with_driver' as const,
      permit_type: 'ALL_INDIA_TOURIST_PERMIT' as const,
      price_per_day: 7000,
    };
    const result = vehicleListingSchema.safeParse(payload);
    expect(result.success).toBe(true);
  });

  it('rejects non-vehicle categories like cameras or electronics', () => {
    const payload = {
      ...validBasePayload,
      category: 'cameras',
    };
    const result = vehicleListingSchema.safeParse(payload);
    expect(result.success).toBe(false);
  });

  it('rejects out-of-bracket seating capacity (e.g. 15 seats for a car)', () => {
    const payload = {
      ...validBasePayload,
      category: 'cars' as const,
      seating_capacity: 15, // Cars are restricted to 4-8
    };
    const result = vehicleListingSchema.safeParse(payload);
    expect(result.success).toBe(false);
    if (!result.success) {
      const issue = result.error.issues.find((i) => i.path.includes('seating_capacity'));
      expect(issue).toBeDefined();
      expect(issue?.message).toContain('cars must have a seating capacity between 4 and 8');
    }
  });

  it('rejects self-drive on heavy group vehicles like tempo_travellers', () => {
    const payload = {
      ...validBasePayload,
      category: 'tempo_travellers' as const,
      seating_capacity: 17,
      driver_option: 'self_drive' as const, // Illegal: with_driver required
    };
    const result = vehicleListingSchema.safeParse(payload);
    expect(result.success).toBe(false);
    if (!result.success) {
      const issue = result.error.issues.find((i) => i.path.includes('driver_option'));
      expect(issue).toBeDefined();
      expect(issue?.message).toContain('requires commercial driver badge (with_driver only)');
    }
  });

  it('rejects with_driver on two-wheelers/bikes', () => {
    const payload = {
      ...validBasePayload,
      category: 'bikes' as const,
      seating_capacity: 2,
      driver_option: 'with_driver' as const, // Bikes are self_drive only
    };
    const result = vehicleListingSchema.safeParse(payload);
    expect(result.success).toBe(false);
    if (!result.success) {
      const issue = result.error.issues.find((i) => i.path.includes('driver_option'));
      expect(issue).toBeDefined();
      expect(issue?.message).toContain('Bikes and two-wheelers are available for self_drive only');
    }
  });

  it('requires RENT_A_CAB permit for agency self-drive cars', () => {
    const payload = {
      ...validBasePayload,
      category: 'cars' as const,
      driver_option: 'self_drive' as const,
      permit_type: 'STATE_PERMIT' as const, // Must be RENT_A_CAB or NOT_APPLICABLE
    };
    const result = vehicleListingSchema.safeParse(payload);
    expect(result.success).toBe(false);
    if (!result.success) {
      const issue = result.error.issues.find((i) => i.path.includes('permit_type'));
      expect(issue).toBeDefined();
      expect(issue?.message).toContain('Self-drive passenger cars and vans require RENT_A_CAB scheme permit');
    }
  });
});
