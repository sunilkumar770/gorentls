# Project: GoRentls Availability Command Center Redesign

## Architecture
The Availability Command Center redesign transforms the passive date picker into an active, high-trust inventory operations hub:
- **Presentation & Ergonomics Layer (`src/components/availability/`)**:
  - `AvailabilityManager`: Master coordinator handling data loading, listing selection, sync status machine, and layout responsiveness.
  - `InventorySwitcher`: Card-based listing carousel with thumbnails, status tags (Live, Draft, Paused), item count, and active checkmark indicators.
  - `AvailabilityHeader` & `SyncStatusIndicator`: Operational header voicing real-time sync state (`Synced`, `Syncing...`, `Sync failed`, `Conflict detected`).
  - `CalendarGrid`: 11 visual states rendering engine with always-visible legend, 2-tap range selection, 64px desktop / 44px mobile touch targets, and keyboard navigation.
  - `ActionPanel`: Contextual drawer (desktop 60/40 sticky side panel, mobile draggable Radix bottom sheet) with date summary, conflict warning banner, reason picker, and optimistic mutation triggers.
  - `BlockedPeriodsList`: Chronological management list distinguishing `MANUAL` blocks (with actionable unblock button) from `BOOKING` reservations (with locked indicator).
- **Service & Server Action Layer (`src/app/actions/availability.ts`, `src/services/availability.ts`)**:
  - `getAvailabilityAction`: Dual-cookie resolution (`gorentals_token` / `token`), JWT verification, RBAC check (`owner_id === claims.sub`), and deduplicated query of `blocked_dates` and `bookings`.
  - `blockDatesAction`: Validates ownership, checks conflict against bookings and existing blocks, safely encodes custom reasons/notes into `reason VARCHAR(50)`, enforces GiST exclusion safety, and revalidates paths (`/listings/[id]`, `/owner/listings/[id]/edit`, `/owner`, `/owner/listings`).
  - `unblockDatesAction`: Validates ownership, rejects customer booking unblocks with `PERMISSION_DENIED`, removes manual block, and revalidates paths.
- **Verification & Test Layer (`__tests__/`, `src/components/availability/__tests__/`)**:
  - Tier 1: Component & Action Unit Tests (`InventorySwitcher`, `CalendarGrid`, `ActionPanel`, `BlockedPeriodsList`, `AvailabilityManager`).
  - Tier 2: Boundary & Corner Cases (`availability-boundaries.test.ts`).
  - Tier 3: Conflict Prevention & Rollback (`availability-conflict-rollback.test.ts`).
  - Tier 4: Real-World Workflows (`availability-command-center-e2e.test.tsx`).

---

## Feature Inventory

| # | Feature | Description | Milestone | Source |
|---|---------|-------------|-----------|--------|
| 1 | Card-Based Gear Switcher | Horizontal card carousel displaying thumbnail, title, status (`Live`, `Draft`, `Paused`), item count, next booking | M2 | ORIGINAL_REQUEST R1 |
| 2 | Active Selection Indicator | Distinct active card indicator (bold border, accent background, checkmark) | M2 | ORIGINAL_REQUEST R1 |
| 3 | Zero-Inventory Empty State | Empty state card with "Add Your First Item" CTA when owner has 0 listings | M2 | ORIGINAL_REQUEST R1 |
| 4 | Operations Header & Sync Pill | Section header with real-time sync status (`Synced`, `Syncing...`, `Sync failed`, `Conflict detected`) | M2 | ORIGINAL_REQUEST R1, R5 |
| 5 | Always-Visible Calendar Legend | Accessible persistent legend matching all rendered date cell styles | M2 | ORIGINAL_REQUEST R2 |
| 6 | 11 Visual Date States | Formal state encoding for Available, Today, Start, Middle, End, Single, Booking Reserved (🔒), Manually Blocked (−), Past, Hover Preview, Conflicted | M2 | ORIGINAL_REQUEST R2 |
| 7 | Two-Tap Range Selection | Deterministic 2-tap range engine with double-tap deselect and bounds validation | M2 | ORIGINAL_REQUEST R2 |
| 8 | Month Navigation & Keyboard Traversal | Month pagination controls preserving active selections; arrow key navigation | M2 | ORIGINAL_REQUEST R2, R6 |
| 9 | Touch Target Compliance | Touch target sizing: 64px on desktop, minimum 44px on mobile viewports | M2 | ORIGINAL_REQUEST R2, R6 |
| 10 | Contextual Action Panel | Desktop sticky 60/40 side panel and mobile draggable bottom sheet | M2 | ORIGINAL_REQUEST R3, R6 |
| 11 | Date Range Summary | Header display showing active listing, selected dates, and calculated total days | M2 | ORIGINAL_REQUEST R3 |
| 12 | Preemptive Conflict Guard | Client overlap detection flagging conflicts with renter bookings and disabling submit | M2 | ORIGINAL_REQUEST R3 |
| 13 | Reason Selector & Custom Note | Reason picker (Maintenance, Personal use, Temporarily unavailable, Custom) with note | M2 | ORIGINAL_REQUEST R3 |
| 14 | Optimistic Blocking & Rollback | Optimistic local block insertion with rollback and toast error on network failure | M2 | ORIGINAL_REQUEST R3, R5 |
| 15 | Blocked Periods Segregated List | Chronological list distinguishing `MANUAL` blocks from `BOOKING` reservations | M2 | ORIGINAL_REQUEST R4 |
| 16 | Actionable Unblocking | "Unblock" button on manual blocks with optimistic removal and rollback | M2 | ORIGINAL_REQUEST R4, R5 |
| 17 | Locked Booking Protection | Booking reservations display 🔒 "Locked" label and prevent unblocking | M2 | ORIGINAL_REQUEST R4 |
| 18 | Blocked Periods Empty State | Friendly illustration when 0 dates are blocked | M2 | ORIGINAL_REQUEST R4 |
| 19 | Extend `blockDatesAction` | Support optional `reason` and `note` safely encoded in `VARCHAR(50)` | M1 | ORIGINAL_REQUEST R3, R5 |
| 20 | Server Pre-Insert Overlap & GiST Handling | Server checks `blocked_dates` overlaps and catches Postgres `23P01` exclusion errors | M1 | ORIGINAL_REQUEST R3, R5 |
| 21 | Booking Deduplication in Query | Deduplicate confirmed bookings present in both `blocked_dates` and `bookings` | M1 | Backend Explorer O4 |
| 22 | Path Revalidation for `/owner/listings` | Add `/owner/listings` to revalidation in `blockDatesAction` and `unblockDatesAction` | M1 | ORIGINAL_REQUEST R5 |
| 23 | Metrics API Inventory Enrichment | Select `images` and `is_available` in `/api/owner/metrics` | M1 | Backend Explorer O6 |
| 24 | Client Service Alignment | Forward `reason` and `note` in `src/services/availability.ts` | M1 | Backend Explorer |
| 25 | Legacy Wrapper & Dashboard Integration | Re-export from `CalendarManager.tsx` and integrate on `/owner` and `/owner/listings/[id]/edit` | M2 | Frontend Explorer |
| 26 | Tier 1 Component Unit Tests | 5 test suites for Switcher, Grid, ActionPanel, BlockedList, Manager | M3 | Spec Miner QA |
| 27 | Tier 2 Boundary & Corner Tests | Boundary test suite for min/max days, leap years, month crossing, 0 listings | M3 | Spec Miner QA |
| 28 | Tier 3 Conflict & Rollback Tests | Conflict collision matrix, optimistic rollback, dual-cookie resolution tests | M3 | Spec Miner QA |
| 29 | Tier 4 Real-World E2E Scenarios | Multi-persona end-to-end workflows and mobile bottom-sheet ergonomics | M3 | Spec Miner QA |
| 30 | Quality Gates Verification | Clean `vitest`, `tsc --noEmit`, and `npm run build` across all 75 routes | M3 | ORIGINAL_REQUEST Gates |

---

## Milestones

| # | Name | Scope | Dependencies | Status |
|---|------|-------|-------------|--------|
| **M1** | Backend Server Actions, Conflict Engine & Data Enrichment | Features #19, #20, #21, #22, #23, #24 | None | DONE |
| **M2** | Frontend Availability Command Center Components & Visual State | Features #1, #2, #3, #4, #5, #6, #7, #8, #9, #10, #11, #12, #13, #14, #15, #16, #17, #18, #25 | M1 | DONE |
| **M3** | Comprehensive 4-Tier Test Suite, Verification Gates & Quality Audits | Features #26, #27, #28, #29, #30 | M1, M2 | DONE |

---

## Interface Contracts

### Server Action: `blockDatesAction`
```typescript
export async function blockDatesAction(
  listingId: string,
  startDate: string,
  endDate: string,
  reason?: string,
  note?: string
): Promise<AvailabilityActionResponse<{ id: string }>>
```
- **Error codes**: `SESSION_EXPIRED`, `PERMISSION_DENIED`, `LISTING_NOT_FOUND`, `INVALID_DATE_RANGE`, `AVAILABILITY_UPDATE_FAILED`
- **Side effects**: Inserts into `public.blocked_dates`, revalidates `/listings/${listingId}`, `/owner/listings/${listingId}/edit`, `/owner`, and `/owner/listings`.

### Server Action: `unblockDatesAction`
```typescript
export async function unblockDatesAction(
  listingId: string,
  blockId: string
): Promise<AvailabilityActionResponse<void>>
```
- **Guards**: Rejects if `blockId.startsWith('booking-')` or if corresponding record has `reason === 'BOOKING'`.
- **Side effects**: Deletes from `public.blocked_dates`, revalidates paths.

### Server Action: `getAvailabilityAction`
```typescript
export interface BlockedRange {
  id: string;
  startDate: string;
  endDate: string;
  reason: 'BOOKING' | 'MANUAL';
  reasonLabel?: string;
}
export async function getAvailabilityAction(
  listingId: string
): Promise<AvailabilityActionResponse<{ blockedRanges: BlockedRange[]; nextBookingDate?: string | null }>>
```

### Component: `AvailabilityManager`
```typescript
export interface AvailabilityManagerProps {
  initialListingId?: string;
  listings?: ListingSummary[];
  className?: string;
}
```

---

## Code Layout

- **Backend / Actions**: `gorentals-frontend/src/app/actions/availability.ts`, `gorentals-frontend/src/services/availability.ts`, `gorentals-frontend/src/app/api/owner/metrics/route.ts`
- **Frontend Components**: `gorentals-frontend/src/components/availability/`
  - `AvailabilityManager.tsx`
  - `InventorySwitcher.tsx`
  - `AvailabilityHeader.tsx`
  - `SyncStatusIndicator.tsx`
  - `CalendarGrid.tsx`
  - `ActionPanel.tsx`
  - `BlockedPeriodsList.tsx`
  - `types.ts`
  - `index.ts`
- **Backward Compatibility**: `gorentals-frontend/src/components/listing/CalendarManager.tsx`
- **Page Integrations**: `gorentals-frontend/src/app/(dashboard)/owner/components/OwnerDashboardContent.tsx`, `gorentals-frontend/src/app/(dashboard)/owner/listings/[id]/edit/page.tsx`
- **Testing Suites**:
  - `gorentals-frontend/src/components/availability/__tests__/` (Component Unit Tests)
  - `gorentals-frontend/__tests__/tier1-feature-coverage/`
  - `gorentals-frontend/__tests__/tier2-boundary-corner-cases/`
  - `gorentals-frontend/__tests__/tier3-cross-feature-combinations/`
  - `gorentals-frontend/__tests__/tier4-real-world-scenarios/`
