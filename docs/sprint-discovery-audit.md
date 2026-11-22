# Ground-Truth Engineering Audit: GoRentals Booking Engine, Travel Pivot & Frontend UX

**Generated:** November 22, 2026  
**Mode:** STRICT READ-ONLY AUDIT  
**Target Repository:** `c:\Users\sunil\Downloads\gorentls`  
**Deliverable Path:** `docs/sprint-discovery-audit.md`

---

## 1. Executive Summary & Sprint Readiness Verdict

This forensic audit was commissioned to establish the ground-truth technical state of the GoRentals codebase and database across three core objectives:
1. **Wiring the New Booking Engine End-to-End:** Connecting the newly created `BookingWidget.tsx`, `BookingCalendar.tsx`, and the atomic lock migration (`20261122000000_booking_engine.sql`) directly into `ListingDetailClient.tsx`, `/checkout`, and payment confirmation.
2. **Purging All Non-Travel Products/Categories:** Identifying and cataloging every remaining database constraint, enum value, feature flag, seed record, route, filter, UI copy, and icon that references legacy categories (cameras, electronics, drones, camping, party, tools, "gear").
3. **Upgrading Frontend UX (`gorentls.com`):** Inventorying active App Router routes, layouts, design tokens (Tailwind CSS v4 `@theme` and `tokens.css`), and identifying friction points in the renter and owner booking funnels.

### Core Verdict
The repository has already made significant architectural progress toward becoming a pure travel-vehicle platform (e.g., category constraint to `cars`, `bikes`, `vans`, `tempo_travellers`, `mini_buses`, `buses` in `20261113130000`, and vehicle specifications in `20261113120000`). However, **three critical integration gaps** must be addressed in the upcoming sprint:
1. **Database NOT NULL Constraint Conflict:** The new `acquire_booking_lock` RPC in `20261122000000_booking_engine.sql` inserts into `public.bookings` using integer paise columns (`base_rental_paise`, `total_trip_paise`, etc.) but omits legacy rupee columns (`total_days`, `rental_amount`, `security_deposit`, `total_amount`), which are defined as `NOT NULL` without defaults in `20260520105541_init_schema.sql`. An unmigrated insert will immediately crash with a Postgres constraint violation.
2. **Disconnected Checkout Flow:** `ListingDetailClient.tsx` still renders an inline `BookingCalendar` with an enquiry modal (`BookingEnquiryModal.tsx`) instead of mounting `BookingWidget.tsx`. Furthermore, `/checkout/page.tsx` ignores `booking_id` from query parameters and attempts to call `createBookingAction` (`create_booking_transaction`), which will conflict with the active hold lock and GiST exclusion constraint.
3. **Residual "Gear" Terminology:** While categories are constrained to vehicles, over 30 UI component and copy files still use "gear", "Acme Gear Rentals", "Browse Gear", and render camera icons.

---

## 2. Database & Migration Audit (`supabase/migrations`)

### 2.1 Table Schemas & Evolutionary Architecture

#### `public.listings`
- **Initial Schema (`20260520105541_init_schema.sql`):** Created with `category VARCHAR(100)`, `price_per_day NUMERIC(12,2)`, `security_deposit NUMERIC(12,2)`, `specifications JSONB`.
- **Expansion (`20261113120000_expand_travel_vehicle_columns.sql`):** Added vehicle-specific columns: `vehicle_subtype`, `seating_capacity`, `has_ac`, `driver_option`, `daily_km_limit`, `extra_km_rate`, `fuel_type`, `transmission`, `registration_number`, `permit_type`, `permit_expiry`, `insurance_expiry`, `fitness_expiry`, `verification_status`.
- **Category Lock (`20261113130000_archive_legacy_and_constrain_categories.sql`):** Enforced `chk_listings_category` CHECK constraint:
  ```sql
  CHECK (status IN ('archived', 'deleted') OR (category IS NOT NULL AND LOWER(category) IN ('cars', 'bikes', 'vans', 'tempo_travellers', 'mini_buses', 'buses')))
  ```
- **Booking Engine Phase 1 (`20261122000000_booking_engine.sql`):** Added `self_drive_rate_paise`, `with_driver_rate_paise`, `deposit_paise`, `advance_pct`, `min_rental_days` with automatic backfill from `price_per_day`.

#### `public.bookings`
- **Initial Schema (`20260520105541_init_schema.sql`):**
  - `id UUID PRIMARY KEY`
  - `listing_id UUID NOT NULL REFERENCES public.listings(id)`
  - `renter_id UUID NOT NULL REFERENCES public.users(id)`
  - `start_date DATE NOT NULL`
  - `end_date DATE NOT NULL`
  - `total_days INTEGER NOT NULL` ⚠️ *(No default!)*
  - `rental_amount NUMERIC(12,2) NOT NULL` ⚠️ *(No default!)*
  - `security_deposit NUMERIC(12,2) NOT NULL` ⚠️ *(No default!)*
  - `total_amount NUMERIC(12,2) NOT NULL` ⚠️ *(No default!)*
  - `status VARCHAR(20) NOT NULL DEFAULT 'PENDING'`
  - `payment_status VARCHAR(20) NOT NULL DEFAULT 'PENDING'`
  - `booking_status VARCHAR(32) NOT NULL DEFAULT 'PENDING_PAYMENT'`
  - `escrow_status escrow_status NOT NULL DEFAULT 'PENDING'`
  - `advance_amount NUMERIC(12,2) NOT NULL DEFAULT 0`
  - `remaining_amount NUMERIC(12,2) NOT NULL DEFAULT 0`
  - `platform_fee NUMERIC(12,2) NOT NULL DEFAULT 0`
  - `gst_amount NUMERIC(12,2) NOT NULL DEFAULT 0`
- **Status Enum Expansion (`20261017000000_schema_contract_remediation.sql`):**
  Added constraint `bookings_status_check` allowing `'PENDING', 'PENDING_OWNER_REVIEW', 'PENDING_PAYMENT', 'CONFIRMED', 'IN_USE', 'IN_PROGRESS', 'RETURNED', 'COMPLETED', 'CANCELLED', 'REJECTED', 'PAYMENT_FAILED', 'NO_SHOW', 'DISPUTED', 'EXPIRED', 'ACTIVE'`.
- **Phase 1 Booking Engine Update (`20261122000000_booking_engine.sql`):**
  Added `rental_mode`, `booking_range DATERANGE GENERATED ALWAYS AS (daterange(start_date, end_date, '[)')) STORED`, `base_rental_paise`, `platform_fee_paise`, `gst_paise`, `deposit_paise`, `total_trip_paise`, `advance_amount_paise`, `balance_handover_paise`, `lock_expires_at TIMESTAMPTZ`.

#### `public.blocked_dates`
- **Initial Schema (`20260520105541_init_schema.sql`):** `id`, `listing_id`, `booking_id`, `start_date DATE`, `end_date DATE`, `reason VARCHAR(50) DEFAULT 'MANUAL'`.
- **Exclusion Constraint (`20260520180127_prevent_overlapping_bookings.sql`):**
  ```sql
  ALTER TABLE public.blocked_dates ADD CONSTRAINT exclude_overlapping_dates
  EXCLUDE USING gist (listing_id WITH =, daterange(start_date, end_date, '[]') WITH &&);
  ```

---

### 2.2 Conflict & Schema Analysis: `20261122000000_booking_engine.sql` vs Existing Migrations

| Migration / Asset | Existing Definition | `20261122000000` Definition | Conflict Severity | Root Cause & Remediation |
| :--- | :--- | :--- | :--- | :--- |
| **`public.bookings` (Legacy Columns)** | `total_days`, `rental_amount`, `security_deposit`, `total_amount` are `NOT NULL` | `acquire_booking_lock` inserts ONLY `*_paise` columns and omits legacy numeric rupee columns | **CRITICAL (Blocker)** | Postgres will throw `null value in column "total_days" violates not-null constraint`. **Fix:** Alter legacy columns to `DROP NOT NULL` with `DEFAULT 0`, AND have `acquire_booking_lock` compute and populate them (`total_days = v_days`, `rental_amount = v_base_rental_paise / 100.0`, etc.) for backward compatibility. |
| **`public.bookings` (Exclusion Constraint)** | None on `bookings` table. Exclusion was only on `blocked_dates` (`20260520180127`). | Adds `prevent_overlapping_active_bookings` on `(listing_id WITH =, booking_range WITH &&)` for `('PENDING_PAYMENT', 'CONFIRMED', 'IN_USE')`. | **COMPATIBLE** | Does not collide with `blocked_dates`. However, existing bookings with status `IN_PROGRESS` or legacy overlaps should be verified prior to applying constraint. |
| **`create_booking_transaction` RPC (`20260922120001`)** | Requires `p_quote_id UUID` from `booking_intents`; uses 32-bit advisory lock `hashtext(...)`; inserts into legacy rupee columns. | Replaced by `acquire_booking_lock` which computes rates directly from `listings` server-side; uses 64-bit advisory lock `hashtextextended(...)`. | **COMPATIBLE (Deprecation Target)** | `create_booking_transaction` must be phased out. If `/checkout` still invokes it, it attempts to double-book dates held by `acquire_booking_lock` and throws error. |
| **Availability RPCs** | `get_active_blocked_intervals` (`20260904000000`) used by Owner Command Center. | `get_listing_unavailable_ranges` (`20261122000000`) returns `(start_date, end_date, reason)` with `(b.end_date - 1)` for 2-layer renter calendar. | **COMPATIBLE** | Both can co-exist. `get_listing_unavailable_ranges` is optimized for renter calendar cell rendering; `get_active_blocked_intervals` serves owner dashboard management. |
| **RLS Direct Insert Restriction (`20260920170000`)** | `no_client_direct_insert_bookings` RESTRICTIVE policy blocks all direct client inserts (`WITH CHECK (false)`). | `acquire_booking_lock` is `SECURITY DEFINER SET search_path = public, pg_temp`. | **COMPATIBLE** | `acquire_booking_lock` runs with definer privileges and safely bypasses client write block as designed. |

---

### 2.3 Non-Travel Database Residue Inventory

1. **Category Slugs & Seeds:**
   - `supabase/migrations/20260520182222_seed_listings.sql`: Seeds `'DSLR Camera Kit'` (`Electronics`) and `'Camping Tent'` (`Outdoors`).
   - `supabase/migrations/20260603120000_add_reviews_and_trust_scores.sql`: Review text references "tutorial on the camera" and "Gear worked flawlessly".
2. **Decommissioned Feature Flags (`20261012120000_launch_equipment_marketplace.sql`):**
   - Flag `'VEHICLE_LISTINGS_PENDING'`: "Cars and bikes paused pending Telangana transport regulatory clearance".
   - Flag `'IS_BETA_ZERO_FEE'`: "GoRentls takes 0% commission during equipment marketplace beta".
   - Both flags should be pruned or inverted to reflect full travel-vehicle operation.
3. **Store Onboarding Categories (`20261022140000_store_onboarding_real_data_readiness.sql`):**
   - Check constraint on `stores.inventory_category`: `CHECK (inventory_category IN ('GENERAL_GEAR_ONLY', 'COMMERCIAL_VEHICLES', 'BOTH'))`.
   - Needs migration to retire `GENERAL_GEAR_ONLY` and lock to `COMMERCIAL_VEHICLES`.
4. **Historical Backups & Rollback Snapshots:**
   - `private.scrubbed_vehicle_listings_backup` (`20261013143000`).
   - `public.listing_archive_rollback_snapshot` (`20261113130000`): Holds previous states of soft-archived equipment.

---

## 3. Booking Engine Wiring Audit (`gorentals-frontend/`)

### 3.1 Listing Detail View (`src/app/(public)/listings/[id]/ListingDetailClient.tsx`)

#### Current Implementation
- **Component Rendered:** Still renders the low-level `<BookingCalendar>` directly twice:
  - Mobile (lines 1083–1130): Embedded in `<div id="booking-calendar-mobile">`
  - Desktop Sticky Sidebar (lines 1320–1360): Embedded in `<div id="booking-calendar">`
- **Enquiry Modal Fallback:** Renders `<BookingEnquiryModal>` when `isOnlineCheckout` is false or when the enquiry button is clicked.
- **Manual Pricing Duplication:** Re-calculates rental days, platform fee, and advance amount inside `ListingDetailClient.tsx` using local state rather than utilizing `@gorentals/booking-core`.
- **Missing Integration:** Does NOT import or render the newly built `<BookingWidget>` (`src/components/booking/BookingWidget.tsx`).

#### Wiring Target
Replace both manual desktop/mobile calendar blocks with:
```tsx
import { BookingWidget } from '@/components/booking/BookingWidget';

// In Desktop Sticky Column (Col 4):
<BookingWidget 
  listing={listing} 
  initialUnavailableRanges={initialUnavailableRanges}
  className="sticky top-24" 
/>

// In Mobile Drawer / Sheet:
<BookingWidget 
  listing={listing} 
  initialUnavailableRanges={initialUnavailableRanges} 
/>
```

---

### 3.2 Checkout & Payment Funnel Trace

```
[BookingWidget.tsx]
       │
       ▼ Calls RPC: supabase.rpc('acquire_booking_lock')
       │ ── Creates booking row (status: 'PENDING_PAYMENT', lock_expires_at: NOW() + 10m)
       │ ── Returns: { booking_id, lock_expires_at, total_trip_paise, advance_amount_paise }
       │
       ▼ Router push: /checkout?item=<listing_id>&booking_id=<booking_id>&start=...&end=...&rental_mode=...
       │
[src/app/checkout/page.tsx]  ⚠️ CURRENT DISCONNECT
       │ ── IGNORES booking_id!
       │ ── Fetches quote from /api/payments/quote (legacy booking_intents)
       │ ── On "Confirm & Reserve", calls createBooking() -> createBookingAction()
       │ ── createBookingAction() calls create_booking_transaction RPC
       │ ── CRASHES: Exclusion constraint violation OR "Item already booked" error!
       │
[src/app/actions/payments.ts]  ⚠️ CURRENCY MISMATCH
       │ ── createOrderAction(): amount = Number(booking.advance_amount || 0)
       │ ── amountPaise = Math.round(amount * 100)
       │ ── CRASHES: booking.advance_amount is NULL because acquire_booking_lock only set advance_amount_paise!
       │
[Razorpay Checkout SDK & Webhook]
       │ ── confirmPaymentAction() calls confirm_payment_and_booking RPC
       │ ── Transitions booking.status to 'CONFIRMED'
```

#### Remediation Architecture for `/checkout`
1. **Read `booking_id` in `checkout/page.tsx`:** If `booking_id` is present in query parameters:
   - Query `public.bookings` for that ID.
   - Extract `lock_expires_at` and render a live countdown banner: *"Holding your vehicle for 09:42 — complete checkout to guarantee reservation."*
   - Skip duplicate `createBookingAction` call; use existing `booking_id` directly for payment order generation.
2. **Harmonize `createOrderAction` in `src/app/actions/payments.ts`:**
   ```ts
   // Support both paise column and legacy rupee column:
   const amountPaise = booking.advance_amount_paise 
     ? Number(booking.advance_amount_paise) 
     : Math.round(Number(booking.advance_amount || 0) * 100);
   ```

---

## 4. Non-Travel & Non-Vehicle Surface Audit

A recursive scan across `gorentals-frontend/src` revealed **34 files** that contain references to non-travel categories or legacy "gear" copy.

### 4.1 Detailed File-by-File Catalog

| File Path | Line(s) | Current Non-Travel Element | Required Sprint Action |
| :--- | :--- | :--- | :--- |
| `src/middleware.ts` | 31–40, 55–65 | Intercepts `cameras`, `electronics`, `drones`, `laptops` for 410 Gone | Retain 410 redirects for SEO equity, but ensure sitemap strips all legacy paths. |
| `src/constants/kyc-dashboard.ts` | 127, 169, 209, 217, 218, 225, 244, 245 | Copy: "Upload high-resolution gear pictures", "+ Add Gear Listing", "gear configuration" | Replace all instances with "vehicle", "+ Add Vehicle Listing", "fleet configuration". |
| `src/constants/bookingStatus.ts` | 85, 86, 92, 93, 99, 100 | Copy: "enjoy your gear", "inspect equipment condition" | Replace with "enjoy your journey", "inspect vehicle condition and odometer reading". |
| `src/app/checkout/page.tsx` | 204, 256, 275, 290, 575, 581 | Copy: "Load gear", "Browse Gear", "Gear not found", "Pick up gear", "Return gear" | Replace with "Vehicle details", "Browse Vehicles", "Vehicle not found", "Pick up vehicle", "Return vehicle". |
| `src/app/book/page.tsx` | 58, 61, 90, 150, 309 | Legacy booking page with "Gear details", "after successful gear receipt" | **Deprecate or delete**; redirect `/book` requests to `/checkout`. |
| `src/app/(public)/components/ListingGrid.tsx` | 26 | Copy: "Professional gear, verified owners, local pickup." | Update to: "Verified tourist vehicles, licensed fleet operators, depot pickup." |
| `src/app/(public)/search/SearchPageClient.tsx` | 1369 | Copy: "We don't have active rental gear listed in {city}..." | Update to: "We don't have active rental vehicles listed in {city}..." |
| `src/app/(public)/rent/[category]/page.tsx` | 254 | Copy: "Register as an owner to start listing your gear!" | Update to: "Register as an owner to start listing your fleet!" |
| `src/app/(public)/rent/[category]/[city]/page.tsx` | 122 | Copy: "...to ensure premium gear is accessible..." | Update to: "...to ensure premium vehicles and tour charters are accessible..." |
| `src/components/owner/OwnerAcquisitionLandingView.tsx` | 16, 422 | Imports and renders `<Camera className="w-6 h-6" />` | Remove `Camera` import; replace with `Car` or `Bus` icon. |
| `src/components/trust/ProtectionExplainer.tsx` | 69, 95 | Copy: "verify the gear condition", "Every owner listing gear..." | Update to: "verify vehicle condition", "Every owner listing commercial vehicles..." |
| `src/components/trust/TrustBadge.tsx` | 84 | Label: `"New Gear"` | Change to `"New Fleet Addition"` or `"New Vehicle"`. |
| `src/components/dashboard/NextBestActionCard.tsx` | 69 | Title: `'Create Your Gear Listing Drafts'` | Change to `'Create Your Vehicle Listing Drafts'`. |
| `src/components/booking/BookingActionBar.tsx` | 30 | Comment: `"rental can be marked returned once gear is back"` | Update comment to `"once vehicle is returned"`. |
| `src/components/booking/ReviewSubmissionModal.tsx` | 145 | Placeholder: `"condition of the gear, the handover process..."` | Update to: `"condition of the vehicle, cleanliness, and driver punctuality..."`. |
| `src/components/availability/AvailabilityHeader.tsx` | 36 | Copy: `"manually block gear for maintenance..."` | Update to: `"manually block vehicle for maintenance or repairs..."`. |
| `src/components/availability/BlockedPeriodsList.tsx` | 49 | Copy: `"Your gear is fully open for renter reservations."` | Update to: `"Your vehicle is fully open for reservations."`. |
| `src/components/availability/AvailabilityManager.tsx` | 337, 425 | Copy: `"switch gear"`, `"Choose a gear item above..."` | Update to: `"switch vehicle"`, `"Choose a vehicle above..."`. |
| `src/components/availability/ActionPanel.tsx` | 43 | Copy: `"Using gear for personal projects or events"` | Update to: `"Vehicle scheduled for servicing or private tour"`. |
| `src/app/(public)/damage-policy/page.tsx` | 12 | Copy: `"Renters must treat rented gear with care."` | Update to: `"Renters and passengers must treat chartered vehicles with care."`. |
| `src/app/(public)/trust/page.tsx` | 14, 39 | Copy: `"before listing any gear"`, `"valuable gear across Hyderabad"` | Update to: `"before listing any vehicle"`, `"commercial fleets across Hyderabad"`. |
| `src/app/(dashboard)/dashboard/profile/page.tsx` | 913, 914 | Copy: `"Gear Lender & Store Operator"`, `"rent gear"` | Update to: `"Fleet Operator & Tour Agency"`, `"charter vehicles"`. |
| `src/app/(dashboard)/owner/profile/page.tsx` | 342 | Copy: `"where renters pick up gear or visit your store"` | Update to: `"where renters inspect and collect vehicles or board charters"`. |
| `src/app/(dashboard)/owner/kyc/page.tsx` | 653 | Copy: `"Your gear listings are active and discoverable"` | Update to: `"Your vehicle listings are active and discoverable"`. |
| `src/app/(dashboard)/owner/compliance/Step1Identity.tsx` | 96 | Placeholder: `"e.g. Acme Gear Rentals Pvt Ltd"` | Update to: `"e.g. Acme Travels & Tours Pvt Ltd or Deccan Fleet Services"`. |
| `src/app/(dashboard)/dashboard/page.tsx` | 273, 526 | Copy: `empty="No active gear"`, `<Link>Explore Gear</Link>` | Update to: `empty="No active vehicles"`, `Explore Vehicles`. |
| `src/app/(dashboard)/dashboard/bookings/page.tsx` | 565, 1009, 1289 | Copy: `"No gear currently out"`, `"returned this gear"`, `"Explore Gear"` | Update to: `"No vehicle currently out"`, `"returned this vehicle"`, `"Explore Vehicles"`. |
| `src/app/(dashboard)/dashboard/bookings/[id]/page.tsx` | 202, 344 | Copy: `'Gear Image'`, `"availability of your gear"` | Update to: `'Vehicle Image'`, `"availability of your vehicle"`. |
| `src/app/(protected)/my-rentals/page.tsx` | 226, 282, 294 | Copy: `"Browse Gear"`, `"Saved Gear"`, `"Explore Gear"` | Update to: `"Browse Vehicles"`, `"Saved Vehicles"`, `"Explore Vehicles"`. |
| `src/app/(protected)/my-rentals/[id]/return/page.tsx` | 114 | Header: `"Gear Return Process"` | Update to: `"Vehicle Handover & Return Inspection"`. |
| `src/app/(auth)/signup/page.tsx` | 197 | Copy: `"list gear and receive payouts"` | Update to: `"list commercial vehicles and receive payouts"`. |
| `src/app/(auth)/admin/login/page.tsx` | 11 | Unused import: `Tent` from `lucide-react` | Remove unused `Tent` icon. |
| `src/utils/downloadInvoice.ts` | 158 | Fallback title: `'Rental Gear'` | Update fallback to `'Charter Vehicle'`. |
| `GORENTALS/src/...` (Spring Boot) | Models & Services | Java services contain legacy `BookingIntent` and `gear` mentions | Decommissioned backend service — keep as archive reference or synchronize DTO names. |

---

## 5. Frontend UI & Component Inventory

### 5.1 Active App Router Page Inventory (`src/app/**`)

The application features **65 active pages** partitioned across 5 layout route groups:

```
src/app/
├── (auth)/
│   ├── admin/login/page.tsx
│   ├── forgot-password/page.tsx
│   ├── login/page.tsx
│   ├── reset-password/page.tsx
│   └── signup/page.tsx
├── (dashboard)/
│   ├── admin/compliance/page.tsx
│   ├── dashboard/
│   │   ├── page.tsx
│   │   ├── bookings/page.tsx
│   │   ├── bookings/[id]/page.tsx
│   │   ├── kyc/page.tsx (and gst, payout, review sub-pages)
│   │   ├── listings/page.tsx
│   │   ├── messages/page.tsx & [conversationId]/page.tsx
│   │   ├── payouts/page.tsx
│   │   └── profile/page.tsx
│   └── owner/
│       ├── bookings/page.tsx
│       ├── compliance/page.tsx
│       ├── drafts/page.tsx
│       ├── kyc/page.tsx
│       ├── listings/page.tsx & [id]/edit/page.tsx
│       ├── onboarding/page.tsx & kyc/page.tsx
│       ├── payouts/page.tsx
│       ├── profile/page.tsx
│       └── verification/page.tsx
├── (protected)/
│   ├── admin/page.tsx (and kyc, kyc-review, kyc-stores, operations, team)
│   ├── create-listing/page.tsx
│   ├── my-rentals/page.tsx & [id]/dispute/page.tsx & [id]/return/page.tsx
│   └── notifications/page.tsx
├── (public)/
│   ├── page.tsx (Homepage)
│   ├── about/page.tsx
│   ├── cancellation-policy/page.tsx
│   ├── contact/page.tsx
│   ├── damage-policy/page.tsx
│   ├── dispute-policy/page.tsx
│   ├── help/page.tsx
│   ├── how-it-works/page.tsx
│   ├── listings/[id]/page.tsx
│   ├── owner-verification/page.tsx
│   ├── pricing/page.tsx
│   ├── privacy/page.tsx
│   ├── refund/page.tsx
│   ├── rent/[category]/page.tsx
│   ├── rent/[category]/[city]/page.tsx
│   ├── rental-agreement/page.tsx
│   ├── search/page.tsx
│   ├── sitemap/page.tsx
│   ├── stores/page.tsx & [id]/page.tsx
│   ├── terms/page.tsx
│   └── trust/page.tsx
├── checkout/
│   ├── page.tsx (Main Checkout)
│   ├── [id]/page.tsx (Dynamic Checkout Form)
│   └── success/page.tsx
├── book/page.tsx (Legacy intermediate booking — Candidate for deprecation)
└── owner/page.tsx (Public Owner Acquisition Landing)
```

---

### 5.2 Shared Layout Components

1. **`Navbar.tsx` (`src/components/layout/Navbar.tsx`):**
   - Sticky glassy navigation with dynamic role badges (`RENTER`, `OWNER`, `ADMIN`).
   - Clean travel navigation links: `Browse` (`/search`), `How It Works` (`/how-it-works`), `List Fleet` (`/owner`), `Stores` (`/stores`), `Help` (`/help`).
   - Responsive mobile drawer with search icon and notification/message badges.
2. **`Footer.tsx` (`src/components/layout/Footer.tsx`):**
   - Footer with categories (`Cars & SUVs`, `Bikes & Scooters`, `Travel Vans`, `Tempo Travellers`, `Mini Buses`, `Tourist Coaches`).
   - Legal links (`Rental Agreement`, `Damage Policy`, `Dispute Policy`, `Cancellation & Refund`, `Privacy`, `Terms`).
3. **`HeroSection.tsx` (`src/app/(public)/components/HeroSection.tsx`):**
   - Travel fleet branding: *"Tour together. Drive anywhere."*
   - Interactive category cards: Tempo Travellers, Bikes & Scooters, Cars & SUVs.
4. **`CategoryGrid.tsx` (`src/app/(public)/components/CategoryGrid.tsx`):**
   - Horizontal tab bar filter mapping Lucide icons (`Car`, `Bike`, `Truck`, `Bus`) to vehicle categories.
5. **`ListingCard.tsx` (`src/app/(public)/components/ListingCard.tsx`):**
   - Renders vehicle title, daily rate, seating capacity, driver options, and verification status badges.

---

### 5.3 Design Tokens & Styling Architecture

The project uses **Tailwind CSS v4** via `@tailwindcss/postcss` and `@import "tailwindcss";` in `src/app/globals.css`, with tokens imported from `src/styles/tokens.css`.

- **Brand Primary:** `#3525cd` (`--color-brand-600`)
- **Brand Hover:** `#2c1eb3` (`--color-brand-700`)
- **Brand Active Tint / Selection:** `#e2dfff` (`--brand-selected`, `--color-brand-50`)
- **Brand Active Border:** `#c3c0ff` (`--brand-selected-border`, `--color-brand-200`)
- **Surface Base (Light Background):** `#f8f9ff` (`--surface-base`)
- **Surface Lowest (Cards / Modals):** `#ffffff` (`--surface-lowest`)
- **Surface Subtle:** `#eff4ff` (`--surface-subtle`)
- **Surface Raised:** `#e5eeff` (`--surface-raised`)
- **Text Primary:** `#0b1c30` (`--text-primary`)
- **Text Secondary:** `#464555` (`--text-secondary`)
- **Text Muted:** `#64748b` (`--text-muted`)
- **Trust & Emerald Status:**
  - Success Background: `#ecfdf5` (`--status-success-bg`)
  - Success Text: `#047857` (`--status-success-text`)
  - Success Border: `#bbf7d0` (`--status-success-border`)

---

## 6. Sprint Plan Recommendations & Execution Roadmap

Based on this audit, here is the structured 4-phase execution plan for the engineering lead:

### Phase 1: Database Migration Harmonization & Safety Patch
1. **Patch `public.bookings` Constraints:**
   - Drop `NOT NULL` on legacy rupee columns `total_days`, `rental_amount`, `security_deposit`, `total_amount` with `DEFAULT 0`.
   - Update `acquire_booking_lock` in `20261122000000_booking_engine.sql` to populate both `*_paise` columns and legacy rupee columns (`total_days = v_days`, `rental_amount = v_base_rental_paise / 100.0`, `security_deposit = v_deposit_paise / 100.0`, `total_amount = v_total_trip_paise / 100.0`).
2. **Decommission Legacy Feature Flags & Store Categories:**
   - Invert `VEHICLE_LISTINGS_PENDING` flag to `false`.
   - Restrict `stores.inventory_category` check to `COMMERCIAL_VEHICLES`.

### Phase 2: Booking Engine Full Wiring & Checkout Integration
1. **Integrate `BookingWidget.tsx` into `ListingDetailClient.tsx`:**
   - Replace manual `<BookingCalendar>` embeds and enquiry modal with `<BookingWidget listing={listing} />`.
2. **Wire `/checkout/page.tsx` to Locked Booking:**
   - Read `booking_id` from search params.
   - Fetch locked booking record from Supabase.
   - Render a 10-minute hold countdown timer (`lock_expires_at`).
   - If user arrives with a valid lock, bypass `createBookingAction` and directly initiate Razorpay order for `booking.advance_amount_paise`.
3. **Patch `createOrderAction` in `src/app/actions/payments.ts`:**
   - Add support for `booking.advance_amount_paise` so Razorpay order amounts are calculated accurately without null errors.

### Phase 3: Purge All Non-Travel Residue
1. **Frontend Copy Sweep (30+ Files):**
   - Execute text replacements across `src/constants/kyc-dashboard.ts`, `src/constants/bookingStatus.ts`, `src/app/checkout/page.tsx`, `src/components/availability/`, etc., converting "gear" to "vehicle" and "fleet".
   - Replace `<Camera>` icon in `OwnerAcquisitionLandingView.tsx` with `<Car>` or `<Bus>`.
2. **Deprecate `/book` Route:**
   - Convert `src/app/book/page.tsx` into a lightweight server redirect to `/checkout` or delete it entirely.

### Phase 4: Frontend UX Upgrade
1. **Sticky Widget & Mobile Floating Bar:**
   - Ensure `BookingWidget` docks smoothly on desktop (sticky top-24) and expands into an accessible bottom sheet on mobile screens.
2. **Instant Visual Feedback:**
   - Add real-time price calculation updates as rental mode switches between Self-Drive and With-Driver.
   - Show badge indicators: "100% Refundable Security Deposit", "Zero Cancellation Fee", "Verified Commercial Driver".
