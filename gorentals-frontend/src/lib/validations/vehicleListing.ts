import { z } from 'zod';

export const VEHICLE_CATEGORIES = [
  'cars',
  'bikes',
  'vans',
  'tempo_travellers',
  'mini_buses',
  'buses',
] as const;

export type VehicleCategory = (typeof VEHICLE_CATEGORIES)[number];

export const DRIVER_OPTIONS = ['self_drive', 'with_driver', 'both'] as const;
export type DriverOption = (typeof DRIVER_OPTIONS)[number];

export const FUEL_TYPES = ['PETROL', 'DIESEL', 'CNG', 'EV'] as const;
export type FuelType = (typeof FUEL_TYPES)[number];

export const TRANSMISSIONS = ['MANUAL', 'AUTOMATIC'] as const;
export type Transmission = (typeof TRANSMISSIONS)[number];

export const PERMIT_TYPES = [
  'ALL_INDIA_TOURIST_PERMIT',
  'STATE_PERMIT',
  'RENT_A_CAB',
  'RENT_A_MOTORCYCLE',
  'CONTRACT_CARRIAGE',
  'NOT_APPLICABLE',
] as const;
export type PermitType = (typeof PERMIT_TYPES)[number];

export const VERIFICATION_STATUSES = ['PENDING', 'VERIFIED', 'REJECTED'] as const;
export type VerificationStatus = (typeof VERIFICATION_STATUSES)[number];

export function normalizeLegacyCategory(val: unknown): unknown {
  if (typeof val !== 'string') return val;
  const lower = val.trim().toLowerCase();
  if (lower === 'car') return 'cars';
  if (lower === 'bike') return 'bikes';
  if (lower === 'van') return 'vans';
  return lower;
}

const listingImageEntrySchema = z
  .string()
  .trim()
  .min(1, 'Image path cannot be empty')
  .refine(
    (val) =>
      !(/^(javascript|data|vbscript):/i.test(val) || /^\/\//.test(val)) &&
      (/^https?:\/\//i.test(val) || !/\s/.test(val)),
    'Each image must be a valid URL or storage path'
  );

/**
 * Non-overlapping seating capacity boundaries per category.
 */
export const CATEGORY_SEATING_LIMITS = {
  bikes: { min: 1, max: 2 },
  cars: { min: 4, max: 8 },
  vans: { min: 9, max: 11 },
  tempo_travellers: { min: 12, max: 26 },
  mini_buses: { min: 27, max: 35 },
  buses: { min: 36, max: 60 },
} as const;

/**
 * Zod schema for vehicle listing payload validation (Form & API route).
 */
export const vehicleListingSchema = z
  .object({
    title: z.string().trim().min(3, 'Title must be at least 3 characters').max(120),
    description: z.string().trim().min(10, 'Description must be at least 10 characters').max(2000),
    category: z.preprocess(
      normalizeLegacyCategory,
      z.enum(['cars', 'bikes', 'vans', 'tempo_travellers', 'mini_buses', 'buses'])
    ),
    vehicle_subtype: z.string().trim().min(2).max(50).optional().nullable(),
    seating_capacity: z
      .number()
      .int('Seating capacity must be a whole number')
      .positive('Seating capacity must be greater than 0'),
    has_ac: z.boolean().default(true),
    driver_option: z.enum(['self_drive', 'with_driver', 'both']),
    daily_km_limit: z
      .number()
      .int('Daily KM limit must be a whole number')
      .nonnegative('Daily KM limit cannot be negative')
      .nullable()
      .optional(),
    extra_km_rate: z
      .number()
      .nonnegative('Extra KM rate cannot be negative')
      .nullable()
      .optional(),
    fuel_type: z.enum(['PETROL', 'DIESEL', 'CNG', 'EV']).optional().nullable(),
    transmission: z.enum(['MANUAL', 'AUTOMATIC']).optional().nullable(),
    registration_number: z
      .string()
      .trim()
      .min(4, 'Registration number must be at least 4 characters')
      .max(20, 'Registration number cannot exceed 20 characters')
      .optional()
      .nullable(),
    permit_type: z.enum([
      'ALL_INDIA_TOURIST_PERMIT',
      'STATE_PERMIT',
      'RENT_A_CAB',
      'RENT_A_MOTORCYCLE',
      'CONTRACT_CARRIAGE',
      'NOT_APPLICABLE',
    ]).default('NOT_APPLICABLE'),
    permit_expiry: z.string().datetime({ offset: true }).nullable().optional(),
    insurance_expiry: z.string().datetime({ offset: true }).nullable().optional(),
    fitness_expiry: z.string().datetime({ offset: true }).nullable().optional(),
    price_per_day: z.number().positive('Daily charter rental rate must be greater than ₹0'),
    security_deposit: z.number().nonnegative('Security deposit cannot be negative').default(0),
    offers_self_drive: z.boolean().optional().nullable(),
    offers_with_driver: z.boolean().optional().nullable(),
    self_drive_price_per_day: z.number().nonnegative().optional().nullable(),
    with_driver_price_per_day: z.number().nonnegative().optional().nullable(),
    driver_notes: z.string().trim().max(500).optional().nullable(),
    self_drive_rate_paise: z.number().int().min(0, 'Self-drive rate cannot be negative').max(100_000_000).optional().nullable(),
    with_driver_rate_paise: z.number().int().min(0, 'With-driver rate cannot be negative').max(100_000_000).optional().nullable(),
    deposit_paise: z.number().int().min(0, 'Deposit cannot be negative').max(100_000_000).optional().nullable(),
    location: z.string().trim().min(2, 'Location is required'),
    city: z.string().trim().min(2, 'City is required'),
    images: z.array(listingImageEntrySchema).min(1, 'At least one vehicle photo is required'),
  })
  .superRefine((data, ctx) => {
    // 1. Validate seating capacity within category non-overlapping bracket
    const limits = CATEGORY_SEATING_LIMITS[data.category];
    if (limits && (data.seating_capacity < limits.min || data.seating_capacity > limits.max)) {
      ctx.addIssue({
        code: z.ZodIssueCode.custom,
        path: ['seating_capacity'],
        message: `${data.category} must have a seating capacity between ${limits.min} and ${limits.max} seats`,
      });
    }

    // 2. Validate driver options per category
    if (data.category === 'bikes' && data.driver_option !== 'self_drive') {
      ctx.addIssue({
        code: z.ZodIssueCode.custom,
        path: ['driver_option'],
        message: 'Bikes and two-wheelers are available for self_drive only',
      });
    }

    if (
      (data.category === 'tempo_travellers' ||
        data.category === 'mini_buses' ||
        data.category === 'buses') &&
      data.driver_option !== 'with_driver'
    ) {
      ctx.addIssue({
        code: z.ZodIssueCode.custom,
        path: ['driver_option'],
        message: `${data.category} requires commercial driver badge (with_driver only)`,
      });
    }

    // 3. Require RENT_A_CAB / RENT_A_MOTORCYCLE permit for self-drive commercial agency listings
    if (
      (data.category === 'cars' || data.category === 'vans') &&
      (data.driver_option === 'self_drive' || data.driver_option === 'both')
    ) {
      if (data.permit_type !== 'RENT_A_CAB' && data.permit_type !== 'NOT_APPLICABLE') {
        ctx.addIssue({
          code: z.ZodIssueCode.custom,
          path: ['permit_type'],
          message: 'Self-drive passenger cars and vans require RENT_A_CAB scheme permit',
        });
      }
    }

    if (data.category === 'bikes' && data.driver_option === 'self_drive') {
      if (data.permit_type !== 'RENT_A_MOTORCYCLE' && data.permit_type !== 'NOT_APPLICABLE') {
        ctx.addIssue({
          code: z.ZodIssueCode.custom,
          path: ['permit_type'],
          message: 'Commercial two-wheeler rentals require RENT_A_MOTORCYCLE scheme permit',
        });
      }
    }

    // 4. Require commercial passenger transport permit for with-driver listings
    if (
      data.driver_option === 'with_driver' ||
      data.category === 'tempo_travellers' ||
      data.category === 'mini_buses' ||
      data.category === 'buses'
    ) {
      const validWithDriverPermits = [
        'ALL_INDIA_TOURIST_PERMIT',
        'CONTRACT_CARRIAGE',
        'STATE_PERMIT',
      ];
      if (!validWithDriverPermits.includes(data.permit_type)) {
        ctx.addIssue({
          code: z.ZodIssueCode.custom,
          path: ['permit_type'],
          message: `${data.category} with driver requires commercial passenger transport permit (AITP, Contract Carriage, or State Permit)`,
        });
      }
    }
  });

export type VehicleListingInput = z.infer<typeof vehicleListingSchema>;

/**
 * Relaxed Zod schema for partial draft saving (publish: false).
 * Only requires title (min 2 chars) and category; all publish-only fields are optional/nullable.
 */
export const draftListingSchema = z.object({
    title: z.string().trim().min(2, 'Title must be at least 2 characters to save a draft').max(120),
    category: z.preprocess(
      normalizeLegacyCategory,
      z.enum(['cars', 'bikes', 'vans', 'tempo_travellers', 'mini_buses', 'buses'])
    ),
    description: z.string().trim().max(2000).optional().nullable(),
    vehicle_subtype: z.string().trim().max(50).optional().nullable(),
    seating_capacity: z
      .number()
      .int('Seating capacity must be a whole number')
      .positive('Seating capacity must be greater than 0')
      .optional()
      .nullable(),
    has_ac: z.boolean().optional().default(true),
    driver_option: z.enum(['self_drive', 'with_driver', 'both']).optional().nullable(),
    daily_km_limit: z
      .number()
      .int('Daily KM limit must be a whole number')
      .nonnegative('Daily KM limit cannot be negative')
      .nullable()
      .optional(),
    extra_km_rate: z
      .number()
      .nonnegative('Extra KM rate cannot be negative')
      .nullable()
      .optional(),
    fuel_type: z.enum(['PETROL', 'DIESEL', 'CNG', 'EV']).optional().nullable(),
    transmission: z.enum(['MANUAL', 'AUTOMATIC']).optional().nullable(),
    registration_number: z.string().trim().max(20).optional().nullable(),
    permit_type: z
      .enum([
        'ALL_INDIA_TOURIST_PERMIT',
        'STATE_PERMIT',
        'RENT_A_CAB',
        'RENT_A_MOTORCYCLE',
        'CONTRACT_CARRIAGE',
        'NOT_APPLICABLE',
      ])
      .optional()
      .nullable(),
    permit_expiry: z.string().datetime({ offset: true }).nullable().optional(),
    insurance_expiry: z.string().datetime({ offset: true }).nullable().optional(),
    fitness_expiry: z.string().datetime({ offset: true }).nullable().optional(),
    price_per_day: z
      .number()
      .nonnegative('Daily charter rental rate cannot be negative')
      .optional()
      .nullable(),
    security_deposit: z
      .number()
      .nonnegative('Security deposit cannot be negative')
      .optional()
      .nullable(),
    offers_self_drive: z.boolean().optional().nullable(),
    offers_with_driver: z.boolean().optional().nullable(),
    self_drive_price_per_day: z.number().nonnegative().optional().nullable(),
    with_driver_price_per_day: z.number().nonnegative().optional().nullable(),
    driver_notes: z.string().trim().max(500).optional().nullable(),
    self_drive_rate_paise: z.number().int().min(0, 'Self-drive rate cannot be negative').max(100_000_000).optional().nullable(),
    with_driver_rate_paise: z.number().int().min(0, 'With-driver rate cannot be negative').max(100_000_000).optional().nullable(),
    deposit_paise: z.number().int().min(0, 'Deposit cannot be negative').max(100_000_000).optional().nullable(),
    location: z.string().trim().optional().nullable(),
    city: z.string().trim().optional().nullable(),
    images: z.array(listingImageEntrySchema).optional().nullable(),
  })
  .superRefine((data, ctx) => {
    if (data.seating_capacity !== undefined && data.seating_capacity !== null) {
      const limits = CATEGORY_SEATING_LIMITS[data.category];
      if (limits && (data.seating_capacity < limits.min || data.seating_capacity > limits.max)) {
        ctx.addIssue({
          code: z.ZodIssueCode.custom,
          path: ['seating_capacity'],
          message: `${data.category} must have a seating capacity between ${limits.min} and ${limits.max} seats`,
        });
      }
    }

    if (data.driver_option !== undefined && data.driver_option !== null) {
      if (data.category === 'bikes' && data.driver_option !== 'self_drive') {
        ctx.addIssue({
          code: z.ZodIssueCode.custom,
          path: ['driver_option'],
          message: 'Bikes and two-wheelers are available for self_drive only',
        });
      }

      if (
        (data.category === 'tempo_travellers' ||
          data.category === 'mini_buses' ||
          data.category === 'buses') &&
        data.driver_option !== 'with_driver'
      ) {
        ctx.addIssue({
          code: z.ZodIssueCode.custom,
          path: ['driver_option'],
          message: `${data.category} requires commercial driver badge (with_driver only)`,
        });
      }
    }
  });

export type DraftListingInput = z.infer<typeof draftListingSchema>;

const FIELD_LABELS: Record<string, string> = {
  title: 'Vehicle title',
  description: 'Description',
  category: 'Vehicle category',
  vehicle_subtype: 'Fleet subtype',
  seating_capacity: 'Seating capacity',
  driver_option: 'Driver option',
  daily_km_limit: 'Daily KM limit',
  extra_km_rate: 'Extra KM rate',
  registration_number: 'Registration number',
  permit_type: 'Tourist permit scheme',
  price_per_day: 'Daily charter rate',
  security_deposit: 'Refundable security deposit',
  location: 'Garage / depot location',
  city: 'City',
  images: 'Vehicle photos',
};

/**
 * Translates raw Zod issues into user-friendly, field-labelled messages so raw
 * library strings (e.g. "Too small: expected number to be >0") never reach the UI.
 */
export function formatZodIssueMessage(issue: z.ZodIssue): string {
  const rawField = issue.path.join('.');
  const label = FIELD_LABELS[rawField] || rawField || 'Field';

  if (issue.message && !issue.message.startsWith('Too small:') && !issue.message.startsWith('Too big:') && !issue.message.startsWith('Invalid input:')) {
    return issue.message;
  }

  if (issue.code === 'too_small') {
    if (issue.origin === 'number') {
      return issue.inclusive === false
        ? `${label} must be greater than ${issue.minimum}`
        : `${label} must be at least ${issue.minimum}`;
    }
    if (issue.origin === 'string') {
      return `${label} must be at least ${issue.minimum} characters`;
    }
    if (issue.origin === 'array') {
      return `${label} requires at least ${issue.minimum} item(s)`;
    }
  }

  if (issue.code === 'too_big') {
    if (issue.origin === 'number') {
      return `${label} must not exceed ${issue.maximum}`;
    }
    if (issue.origin === 'string') {
      return `${label} cannot exceed ${issue.maximum} characters`;
    }
  }

  return issue.message || `${label} is invalid`;
}
