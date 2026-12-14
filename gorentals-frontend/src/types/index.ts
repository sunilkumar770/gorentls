// ────────────────────────────────────────────────────────────
// Canonical type definitions — single source of truth for
// all frontend components. Sync with backend enums exactly.
// ────────────────────────────────────────────────────────────

// ── Enums (must match Spring Boot BookingStatus exactly) ─────
export type BookingStatus =
  | 'PENDING'
  | 'PENDING_OWNER_REVIEW'
  | 'PENDING_PAYMENT'
  | 'CONFIRMED'
  | 'IN_USE'
  | 'IN_PROGRESS'
  | 'RETURNED'
  | 'COMPLETED'
  | 'CANCELLED'
  | 'REJECTED'
  | 'PAYMENT_FAILED'
  | 'NO_SHOW'
  | 'DISPUTED'
  | 'EXPIRED';


export type PaymentStatus =
  | 'PENDING'
  | 'INITIATED'
  | 'COMPLETED'
  | 'CAPTURED'
  | 'PAID'         // legacy alias — treat same as COMPLETED
  | 'FAILED'
  | 'REFUNDED';

export type UserRole =
  | 'RENTER'
  | 'OWNER'
  | 'ADMIN'
  | 'SUPER_ADMIN';

export type RentalMode =
  | 'SELF_DRIVE'
  | 'WITH_DRIVER';

// ── Image ─────────────────────────────────────────────────────
export interface ListingImage {
  id:             string;
  listing_id?:    string;
  image_url:      string;
  is_primary:     boolean;
  display_order?: number;
}

// ── Store ─────────────────────────────────────────────────────
export interface Store {
  id:                  string;
  owner_id:            string;
  store_name:          string;
  store_description:   string | null;
  store_logo_url:      string | null;
  store_rating:        number;
  store_city:          string | null;
  verification_status: 'verified' | 'pending' | 'rejected';
  is_active:           boolean;
}

// ── User shapes ───────────────────────────────────────────────
export interface UserSummary {
  id:       string;
  fullName: string;
  email:    string;
  phone?:   string;
}

export interface User extends UserSummary {
  role:      UserRole;
  createdAt: string;
}

// ── Verified Address Contract (Two-Tier Architecture) ──────────
export type AddressTrustLevel = 'HIGH_TRUST' | 'MODERATE_TRUST' | 'LOW_TRUST' | 'UNVERIFIED';

export type AddressSource = 'autocomplete' | 'geolocation' | 'map_pin' | 'url' | 'manual' | 'backfill_geocoded';

export interface VerifiedBaseLocation {
  placeId: string;
  formattedAddress: string;
  locality: string;
  city: string;
  state: string;
  postalCode: string;
  country: string;
  lat: number;
  lng: number;
  accuracyMeters?: number | null;
  source: AddressSource;
  trustLevel: AddressTrustLevel;
  isVerified: boolean;
  verifiedAt?: string | null;
}

export interface UnitDetails {
  unitNumber?: string;    // Flat / Door / Shop No / Floor
  buildingName?: string;  // Apartment / Complex / Mall name
  streetLine2?: string;   // Secondary street or lane
  landmark?: string;      // Nearby landmark
}

export interface VerifiedAddress extends VerifiedBaseLocation, UnitDetails {
  addressLine: string;    // Full composed address line
  addressLine2?: string;  // Legacy alias for Unit / Secondary details
  mapUrl?: string;        // Canonical Google Maps share link
  schemaVersion?: number; // Versioning for JSONB / future evolutions (default 1)
}

export type ListingStatus = 'draft' | 'active' | 'archived' | 'deleted';

// ── Listing ───────────────────────────────────────────────────
export interface Listing {
  id: string;
  title: string;
  description: string | null;
  category: string;
  subcategory: string | null;
  vehicle_subtype?: string | null;
  seating_capacity?: number | null;
  has_ac?: boolean;
  driver_option?: 'self_drive' | 'with_driver' | 'both' | string | null;
  daily_km_limit?: number | null;
  extra_km_rate?: number | null;
  fuel_type?: string | null;
  transmission?: string | null;
  registration_number?: string | null;
  permit_type?: string | null;
  permit_expiry?: string | null;
  insurance_expiry?: string | null;
  fitness_expiry?: string | null;
  verification_status?: 'PENDING' | 'VERIFIED' | 'REJECTED' | string | null;
  previous_status?: string | null;
  condition?: string | null;
  specifications?: Record<string, any> | null;
  price_per_day: number;
  self_drive_rate_paise?: number | null;
  with_driver_rate_paise?: number | null;
  deposit_paise?: number | null;
  advance_pct?: number | null;
  min_rental_days?: number | null;
  offers_self_drive?: boolean;
  offers_with_driver?: boolean;
  self_drive_price_per_day?: number | null;
  with_driver_price_per_day?: number | null;
  driver_notes?: string | null;
  // CamelCase aliases
  offersSelfDrive?: boolean;
  offersWithDriver?: boolean;
  selfDrivePricePerDay?: number | null;
  withDriverPricePerDay?: number | null;
  driverNotes?: string | null;
  security_deposit: number;
  is_available: boolean;
  is_published: boolean;
  status?: ListingStatus | string;
  is_bookable?: boolean;
  archived_at?: string | null;
  deleted_at?: string | null;
  has_future_bookings?: boolean;
  next_booking_date?: string | null;
  fleet_total_units?: number;
  fleet_active_units?: number;
  created_at: string;
  updated_at?: string;
  owner_id?: string;
  city?: string | null;
  state?: string | null;
  location?: string | null;
  map_url?: string | null;
  latitude?: number | null;
  longitude?: number | null;
  formatted_address?: string | null;
  place_id?: string | null;
  locality?: string | null;
  postal_code?: string | null;
  unit_number?: string | null;
  building_name?: string | null;
  landmark?: string | null;
  address_source?: AddressSource | string | null;
  trust_level?: AddressTrustLevel | string | null;
  accuracy_meters?: number | null;
  is_address_verified?: boolean;
  address_verified_at?: string | null;
  images?: string[] | null;
  listing_images: { id: string; image_url: string }[];
  owner?: {
    id: string;
    fullName: string;
    email: string;
    kycStatus: string;
    trustScore?: number;
    kycVerified?: boolean;
    paymentVerified?: boolean;
  };
  stores?: {
    id: string;
    store_name: string;
    store_slug?: string | null;
    store_city: string;
    verification_status: string;
  };
  total_ratings?: number;
  rating_count?: number;
  blocked_dates?: { start_date: string; end_date: string; reason: string }[];
}

// ── Search filters ────────────────────────────────────────────
export interface SearchFilters {
  category?:    string;
  city?:        string;
  min_price?:   number;
  max_price?:   number;
  sort?:        'price_asc' | 'price_desc' | 'newest' | 'rating';
  page?:        number;
  size?:        number;
  rental_mode?: RentalMode | string;
  rentalMode?:  RentalMode | string;
  seating_capacity?: number | string;
  has_ac?:      boolean | string;
  driver_option?: string;
  fuel_type?:   string;
}

// ── BookingListing — lean shape returned inside booking responses ────────────
export interface BookingListing {
  id:              string;
  title:           string;
  city?:           string;
  state?:          string;
  location?:       string;
  map_url?:        string | null;
  latitude?:       number | null;
  longitude?:      number | null;
  pricePerDay?:    number;
  securityDeposit?: number | null;
  images?:         string[] | null;
  listing_images?: ListingImage[];
  type?:           string;
  offers_self_drive?: boolean;
  offers_with_driver?: boolean;
  self_drive_price_per_day?: number | null;
  with_driver_price_per_day?: number | null;
  offersSelfDrive?: boolean;
  offersWithDriver?: boolean;
  selfDrivePricePerDay?: number | null;
  withDriverPricePerDay?: number | null;
}

/** @deprecated use Listing instead — keep for backward-compat with existing components */
export type ListingSummary = BookingListing;

// ── Booking ───────────────────────────────────────────────────
// Backend may return startDate/endDate OR checkInDate/checkOutDate.
// Always use getBookingStartDate() / getBookingEndDate() from utils.ts.
export interface Booking {
  id:              string;
  listing:         BookingListing;
  renter:          UserSummary;
  owner:           UserSummary;
  startDate:       string;          // primary field
  endDate:         string;          // primary field
  checkInDate?:    string;          // fallback alias
  checkOutDate?:   string;          // fallback alias
  totalDays:       number;
  rentalAmount:    number;
  securityDeposit: number;
  totalAmount:     number;
  gstAmount?:      number;      // ← Phase 1: 18% GST on rentalAmount
  platformFee?:    number;      // ← Phase 1: 5% platform fee
  rental_mode?:    RentalMode | string | null;
  rentalMode?:     RentalMode | string | null;
  status:          BookingStatus;
  bookingStatus?:  string;
  booking_status?: string;
  paymentStatus:   PaymentStatus;
  message?:        string;
  razorpayOrderId?:   string;
  razorpayPaymentId?: string;
  createdAt:       string;
  updatedAt:       string;
}

// ── Spring Boot paged response ────────────────────────────────
export interface PagedResponse<T> {
  content:       T[];
  totalPages:    number;
  totalElements: number;
  number:        number;  // 0-indexed current page
  size:          number;
  first:         boolean;
  last:          boolean;
}

// ── Auth ──────────────────────────────────────────────────────
export interface AuthTokens {
  accessToken:  string;
  refreshToken?: string;
  userType:     UserRole;
  userId:       string;
  email:        string;
}

// ─────────────────────────────────────────────────────────────
// Additions: Profile · Notification · Conversation · Message
// ─────────────────────────────────────────────────────────────

// ── User profile ──────────────────────────────────────────────
export interface Profile {
  id:          string;
  fullName:    string;
  email:       string;
  phone?:      string;
  role:        UserRole;
  userType:    UserRole; // Unified field for RBAC
  storeName?:  string;
  isVerified?: boolean;
  bio?:        string;
  avatarUrl?:  string;
  profilePicture?: string;
  kycDocumentType?: string;
  kycDocumentId?: string;
  kycDocumentUrl?: string;
  address?: string;
  pincode?: string;
  postal_code?: string;
  city?:       string;
  state?:      string;
  formatted_address?: string;
  place_id?: string;
  latitude?: number | null;
  longitude?: number | null;
  locality?: string;
  unit_number?: string;
  building_name?: string;
  landmark?: string;
  address_source?: AddressSource | string;
  trust_level?: AddressTrustLevel | string;
  accuracy_meters?: number | null;
  is_address_verified?: boolean;
  address_verified_at?: string;
  dateOfBirth?: string;
  kycStatus?:  'NOT_SUBMITTED' | 'PENDING' | 'PENDING_REVIEW' | 'SUBMITTED' | 'APPROVED' | 'REJECTED' | string;
  isActive?:   boolean;
  autoApproveBookings?: boolean;
  listingCount?:        number;
  publishedListingCount?: number;
  createdAt:   string;
  updatedAt:   string;
  subscriptionStatus?: string;
  planType?:           string;
  subscriptionExpiry?: string;
}

// ── Notifications ─────────────────────────────────────────────
export type NotificationType =
  | 'BOOKING_UPDATE'
  | 'PAYMENT'
  | 'MESSAGE'
  | 'KYC_UPDATE'
  | 'SYSTEM';

export interface Notification {
  id:        string;
  userId:    string;
  title:     string;
  message:   string;
  type:      NotificationType;
  isRead:    boolean;
  link?:     string;
  createdAt: string;
}

export interface NotificationPage {
  content:       Notification[];
  totalPages:    number;
  totalElements: number;
  number:        number;
  unreadCount:   number;
}

// ── Messaging ─────────────────────────────────────────────────
export interface ChatMessage {
  id:             string;
  conversationId: string;
  senderId:       string;
  senderName:     string;
  content:        string;
  isRead:         boolean;
  createdAt:      string;
}

export interface Conversation {
  id:             string;
  listingId?:     string;
  listingTitle?:  string;
  listingImage?:  string;
  otherUser:      UserSummary;  // the person you're talking TO
  lastMessage?:   string;
  lastMessageAt?: string;
  unreadCount:    number;
  createdAt:      string;
}

// ── Availability & Fleet Capacity ─────────────────────────────
export interface BlockedRange {
  startDate:   string;   // YYYY-MM-DD
  endDate:     string;   // YYYY-MM-DD
  reason:      'BOOKING' | 'MANUAL' | 'PENDING_REQUEST';
  id?:         string;
  reasonLabel?: string;
  unitsBlocked?: number;
  fleetUnitId?: string | null;
  unitLabel?: string | null;
}

export interface FleetUnitItem {
  id: string;
  listingId: string;
  ownerId: string;
  unitLabel: string;
  registrationNumber?: string | null;
  permitType?: string | null;
  permitExpiry?: string | null;
  insuranceExpiry?: string | null;
  fitnessExpiry?: string | null;
  verificationStatus: 'PENDING' | 'VERIFIED' | 'REJECTED';
  unitStatus: 'ACTIVE' | 'MAINTENANCE' | 'INACTIVE';
  notes?: string | null;
}

export interface FleetSummary {
  totalUnits: number;
  activeUnits: number;
  isMultiUnit: boolean;
}

export interface DayCapacityInfo {
  day: string;
  totalUnits: number;
  bookedUnits: number;
  pendingUnits: number;
  manualBlockedUnits: number;
  availableUnits: number;
}

export interface AvailabilityResponse {
  blockedRanges: BlockedRange[];
  nextBookingDate?: string | null;
  fleetSummary?: FleetSummary;
  dailyCapacity?: Record<string, DayCapacityInfo>;
  fleetUnits?: FleetUnitItem[];
}
