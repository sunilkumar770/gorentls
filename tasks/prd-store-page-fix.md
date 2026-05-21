# PRD: Fix Stores Page — Wrong Store Opens Bug

## Problem
When a user clicks on a store from the Stores page (after searching by location), the wrong store opens (or a 404). This is a critical navigation bug.

## Root Cause Analysis

### Bug 1: No `/stores/[id]` dynamic route exists
- `/stores/page.tsx` renders store cards with links to `/stores/${store.id}`
- The directory `/stores/[id]/page.tsx` does NOT exist
- Result: clicking any store card leads to a 404 or no-op navigation

### Bug 2: Mock stores use integer IDs; backend uses UUIDs
- `MOCK_STORES` has IDs 1–8 (hardcoded integers)
- Backend `Listing.stores.id` is a real **UUID** (owner's user ID)
- These are completely disconnected — mock store IDs never match any real data

### Bug 3: Listings page "View Store" always falls back to `/stores/1`
- `/listings/[id]/page.tsx` line 240:
  `href={'/stores/${listing.stores?.id || '1'}'}`
- When `listing.stores.id` is null/undefined, this always links to `/stores/1` (always the same mock store)

### Bug 4: Stores page never fetches real data
- `MOCK_STORES` is a hardcoded constant — no API call is ever made
- City/search filtering applies only to these 8 fictional owners
- Real backend owners from the DB are never shown

## Available Backend Endpoints
- `GET /api/listings/search?city=&category=` — public search with pageable result; each result includes `owner: { id, fullName }`
- `GET /api/listings/{id}` — single listing with owner info
- `GET /api/listings` — all listings with city/category filter
- No public `/api/stores/{ownerId}` or `/api/owners/{id}` endpoint exists (would need to be added OR we derive store data from listing results)

## Strategy for the Fix
Since there is no dedicated public `/api/owners/{id}` endpoint, we derive store data from listings:
- **Stores page:** Fetch `GET /api/listings` → group by `owner.id` → each unique owner = one store card
- **Store detail page `/stores/[id]` (id = owner UUID):** Fetch `GET /api/listings?ownerId={id}` — but this param doesn't exist. Instead, fetch all listings and filter client-side by `owner_id === id`. This is acceptable for MVP since listing count per store is small.
- **Long term:** Add `GET /api/listings/by-owner/{ownerId}` backend endpoint (optional enhancement)

## User Stories

### US-001: Fix `/stores/page.tsx` — Replace Mock Data with Real API
**As a user**, when I visit the Stores page, I should see **real owners** who have published listings, not fictional mock data.

**Acceptance Criteria:**
- Remove `MOCK_STORES` constant entirely
- On mount, call `GET /api/listings?size=100` to fetch all published listings
- Derive unique owners from the listing results (`listing.owner_id`, `listing.stores.id`, `listing.stores.store_name`, `listing.stores.store_city`)
- Each unique `owner_id` = one store card, showing their name, city, item count, and listing categories as tags
- City filter tabs work against **real** city data from listings
- Text search filters by owner name or city
- Store card links go to `/stores/${ownerId}` where `ownerId` is the backend UUID
- Show a loading skeleton and empty state

### US-002: Create `/stores/[id]/page.tsx` — Store Detail Page
**As a user**, when I click a store card, I should see that owner's profile and all their listings.

**File to create:** `src/app/(public)/stores/[id]/page.tsx`

**Acceptance Criteria:**
- Read `id` from URL params (this is the owner UUID)
- Fetch all listings and filter by `owner_id === id` to get this store's listings (use `GET /api/listings?size=100`)
- Display the owner's name, city, verified badge, member-since date, item count
- Display a grid of listing cards (reuse `ListingCard` component)
- Each listing card links to `/listings/${listing.id}` (the correct listing detail page)
- Handle loading, empty, and error states
- Breadcrumb: Home → Stores → {Store Name}

### US-003: Fix "View Store" link in `/listings/[id]/page.tsx`
**As a user**, when I click "View Store" on a listing detail page, I should see the actual owner's store page.

**Acceptance Criteria:**
- Remove the `|| '1'` fallback from line 240
- Change to: `href={listing.stores?.id ? '/stores/${listing.stores.id}' : '/stores'}`
- If no owner ID exists, link to the Stores index (`/stores`) instead of a hardcoded mock store

### US-004: Add `getListingsByOwner` to the frontend listings service
**Acceptance Criteria:**
- In `src/services/listings.ts`, add:
  ```ts
  export async function getListingsByOwner(ownerId: string): Promise<Listing[]> {
    const res = await api.get('/listings', { params: { size: 100 } });
    const all: Listing[] = (res.data.content ?? []).map(mapListingResponse);
    return all.filter(l => l.owner_id === ownerId);
  }
  ```
- Use this function in the new `/stores/[id]/page.tsx`

## Files to Change
- `src/app/(public)/stores/page.tsx` — replace mock data with real API [MODIFY]
- `src/app/(public)/stores/[id]/page.tsx` — create new store detail page [NEW]
- `src/app/listings/[id]/page.tsx` — fix "View Store" fallback link [MODIFY]
- `src/services/listings.ts` — add `getListingsByOwner` utility [MODIFY]

## Verification
1. Navigate to `/stores` → should show real owner names and cities from backend
2. Click any store card → should navigate to `/stores/{owner-uuid}` and show that owner's listings
3. Navigate to any listing → click "View Store" → should navigate to the correct owner's store page
4. Apply city filter on Stores page → should correctly filter real owners
