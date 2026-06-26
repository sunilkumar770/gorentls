# GoRentls Launch Risk Register

This document tracks potential operational, technical, and compliance risks, their calculated severity, and planned mitigations.

---

## 1. Risk Matrix

| Risk ID | Description | Severity | Impact | Mitigation Strategy | Owner |
| :--- | :--- | :--- | :--- | :--- | :--- |
| **RSK-001** | **Active Edge Middleware Bypass**<br>Authentication check is completely disabled at edge level. Renter/Owner/Admin dashboards accessed via direct URL manipulation. | **Critical** (P0) | High | Rename or map `proxy.ts` to standard `src/middleware.ts` configuration to block requests before layout execution. | Tech Lead |
| **RSK-002** | **Accidental Production Money Settlements**<br>Renter initiates payment in checkout, and real money transaction triggers Razorpay without KYC check. | **Critical** (P0) | High | Implement a robust `PAYMENTS_ENABLED=false` flag. Block server-side action calls and use mock payment adapters. | Financial Ops |
| **RSK-003** | **Platform Fee Accounting Discrepancy**<br>Renter pays 10% fee on frontend, but backend calculates 5%. Unreconciled balances occur in payouts. | **High** (P0) | Medium | Set `PLATFORM_FEE_RATE = 0.05` (5%) on frontend to match Java `PricingCalculator.java` logic. | Tech Lead / QA |
| **RSK-004** | **KYC Document Storage Exposure**<br>Owner uploads Aadhaar card to public Supabase bucket. RLS policies allow guest users to read documents. | **High** (P0) | High | Restrict Supabase storage policy for `kyc-documents` bucket to authenticated users who are either the uploader or administrators. | SecOps |
| **RSK-005** | **SEO Indexation of Empty Placeholders**<br>Google indexes dynamic routes for cities other than Hyderabad (e.g. Mumbai, Chennai) displaying "No listings found". | **Medium** (P3) | Low | Inject a `<meta name="robots" content="noindex, follow">` tag to dynamic category/city pages if the city is not Hyderabad. | SEO Lead |
| **RSK-006** | **Cumulative Layout Shift (CLS) on Badges**<br>Slow-loading verification status badges load after text rendering, pushing details down. | **Low** (P8) | Low | Dedicate a fixed aspect ratio wrapper or skeleton block for trust status icons to avoid layout jumps. | Frontend Designer |

---

## 2. Risk Mitigation Checklist

- [ ] Execute `npx tsc --noEmit` and check for type safety before every commit.
- [ ] Run a test database dump (`npx supabase db dump`) to secure state.
- [ ] Perform a mock user sign-up, listing creation, and check out in Sandbox Mode.
- [ ] Crawl sitemap links using browser testing tools to verify 0 broken redirects.
- [ ] Test edge security redirects on anonymous window.
