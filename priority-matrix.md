# GoRentls Launch Priority Matrix

This document maps all confirmed launch blockers to their resolution priority (P0 to P3) and phases.

---

## 1. Priority Categorization

### P0 — Safety, Build Integrity & Financial Compliance
*Issues that block deployment safety, expose sensitive data, or allow live transactions without compliance approvals.*
* **Active Middleware Activation**: The edge auth checks in `proxy.ts` are completely inactive.
  * *Impact*: High security vulnerability.
  * *Resolution*: Add `src/middleware.ts` linking to `src/proxy.ts`.
* **Payments Feature Flag & Gate**: Real checkout flows attempt to charge live credit card rails.
  * *Impact*: High liability / legal compliance failure.
  * *Resolution*: Add `PAYMENTS_ENABLED` and `SANDBOX_MODE` gates.
* **Pricing Engine Inconsistency**: Frontend charges 10% platform fee, backend ledger expects 5%.
  * *Impact*: Payout calculation failures, merchant discrepancies.
  * *Resolution*: Centralize platform fee calculation to 5% (`0.05`) in `src/lib/pricing.ts` and `constants/index.ts`.

### P1 — Brand Compliance & Basic Navigation
*Issues that degrade user trust, lead to 404 navigation loops, or present inconsistent identity.*
* **Brand Standardization**: Inconsistent names ("GoRentals" vs "GoRentls", "gorentals.in" vs "gorentls.com").
  * *Impact*: High brand confusion.
  * *Resolution*: Standardize to GoRentls and `gorentls.com` everywhere.
* **Broken Footer Links / Missing Public Pages**: Links to About, Contact, Refund, Trust, and Owner Verification point to 404s.
  * *Impact*: Bad UX, indexing failures.
  * *Resolution*: Create the missing pages and link them sitewide.

### P2 — EEAT (Experience, Expertise, Authoritativeness, Trustworthiness) & Metrics
*Issues that fabricates marketplace volume or tricks users with fake trust scores.*
* **Fake/Hardcoded Ratings & Review Counts**: Reviews and ratings are hardcoded to "12 Reviews" or "4.9".
  * *Impact*: Compliance penalty, deceptive design practices.
  * *Resolution*: Show actual ratings from listings or safe "no reviews yet" states.
* **Trust Badges Validation**: Displaying badges without real database validations.
  * *Impact*: Low credibility.
  * *Resolution*: Display badges conditionally based on owner KYC status and store type.

### P3 — Growth, Local SEO & Analytics
*Optimizations that enable search indexation, local domination, and tracking funnel conversions.*
* **Thin Dynamic Local SEO Pages**: Dynamic routes under `/rent` have thin content.
  * *Impact*: Poor organic search ranking.
  * *Resolution*: Populate Hyderabad-specific category landing pages with 1000+ words unique content, custom FAQs, and schemas.
* **Missing Analytics & Tracking Pixels**: GTM, MS Clarity, and Meta Pixels are missing.
  * *Impact*: Blind funnel optimization.
  * *Resolution*: Implement a standard `analytics.ts` script.

---

## 2. Phase-by-Phase Roadmap Mapping

```
+-------------------------------------------------------------+
| PHASE 1: Safety & Gating (P0)                               |
| - Create release-v1-backup branch                           |
| - Create staging configuration                              |
| - Activate Edge Middleware                                  |
| - Implement PAYMENTS_ENABLED, SANDBOX_MODE flags            |
+------------------------------+------------------------------+
                               |
                               v
+-------------------------------------------------------------+
| PHASE 2: Brand & Navigation (P1)                            |
| - Standardize brand to GoRentls                             |
| - Point all domains to gorentls.com                         |
| - Fix 404s, create /about, /contact, /refund, /trust        |
+------------------------------+------------------------------+
                               |
                               v
+-------------------------------------------------------------+
| PHASE 3: Trust & EEAT (P2)                                  |
| - Link Trust Center & Owner Verification                    |
| - Fetch real DB ratings & rental count metrics              |
| - Render conditional KYC status levels                      |
+------------------------------+------------------------------+
                               |
                               v
+-------------------------------------------------------------+
| PHASE 4: Booking Lifecycle & Core (P0/P2)                   |
| - Implement Booking State Machine                           |
| - Align Platform Fee rates (5%)                             |
| - Centralize pricing calculations                           |
+------------------------------+------------------------------+
                               |
                               v
+-------------------------------------------------------------+
| PHASE 5-7: SEO, Hyderabad Local SEO & Analytics (P3)        |
| - Canonical tags, Robots/Sitemap verification               |
| - Hyderabad SEO landing pages (1000+ words)                 |
| - GA4, Microsoft Clarity, Meta Pixel event triggers         |
+-------------------------------------------------------------+
```
