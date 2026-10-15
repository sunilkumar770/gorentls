# Regulatory Status: Telangana Transport Legal Boundary

**Status:** ACTIVE REGULATORY PAUSE (VEHICLES HARD-BLOCKED)  
**Effective Date:** October 2026  
**Jurisdiction:** Telangana, India  
**Applicable Categories:** Cars, Motorbikes, Scooters, Commercial Vehicles  

---

## 1. Statutory Context & Legal Background

Under the **Motor Vehicles Act, 1988**, and corresponding central/state schemes:
1. **Rent a Cab Scheme, 1989**: Commercial rental of four-wheelers requires licensed operators possessing valid permits, registered commercial vehicles (yellow-on-black number plates in Telangana), and dedicated garage/parking infrastructure.
2. **Rent a Motorcycle Scheme, 1997**: Two-wheeler rental requires licensing from the State Transport Authority (STA) / Regional Transport Authority (RTA) with prescribed fleet minimums.
3. **Insurance & Liability**: Private registration vehicles cannot be lawfully rented out for commercial hire; standard comprehensive insurance policies exclude commercial rental and indemnity risks.

---

## 2. Decision: Hard Freeze on Vehicle Listings

Pending a formal, signed legal opinion from Telangana transport counsel and regulatory clearance:
- **No motor vehicle listings are permitted to be published on GoRentls.**
- The platform restricts active launch inventory **exclusively to Cameras, Photography Equipment, Lighting, Sound, and Event Gear**.
- Non-motorized equipment is governed under the Indian Contract Act, 1872 (Bailment of Goods) and GST laws, operating completely outside the Motor Vehicles Act rental permit restrictions.

---

## 3. Technical Enforcement Matrix

The vehicle freeze is enforced across all layers of the platform:

| Layer | Implementation | Behavior |
|---|---|---|
| **Database** | `public.feature_flags` table | `VEHICLE_LISTINGS_PENDING = true` |
| **API Create** | `POST /api/owner/listings` | Rejects non-equipment categories (`cars`, `bikes`, `vehicles`) with HTTP 400. |
| **API Publish** | `PATCH /api/owner/listings/[id]/publish` | Rejects vehicle categories (`cars`, `car`, `bikes`, `bike`) with HTTP 403. |
| **Frontend Wizard** | `src/app/(protected)/create-listing/page.tsx` | Cars and Bikes category cards are permanently `disabled={true}` with an amber warning badge: *"Temporarily paused pending commercial rental permit regulations."* |
| **Public Search** | `src/services/listings.ts` | Default queries filter for active equipment and non-vehicle categories. |

---

## 4. Unfreeze Protocols & Exit Criteria

Vehicles will remain strictly disabled until the following legal prerequisites are fulfilled and committed to the repository:
1. Signed legal opinion from an accredited Telangana transport advocate confirming operator vs aggregator statutory boundaries.
2. Verified integration with Telangana RTA permit verification if required.
3. Commercial rental insurance partnership agreement in place covering third-party and self-drive liabilities.
4. Executive sign-off and migration reversing `VEHICLE_LISTINGS_PENDING` to `false`.
