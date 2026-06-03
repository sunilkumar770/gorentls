# GoRentls Quality Assurance Audit Report (Hyderabad Beta Launch)

**Date**: June 3, 2026  
**Auditor**: Principal QA Engineer  
**Status**: **VERIFIED / PASSING WITH CONDITIONS**  

---

## 1. Route & Sitemap Verification

All dynamic sitemap URLs, robots config, and canonical redirects were audited using automated scripts.

| URL / Route | Status Code | Expected Status | Status | Notes |
| :--- | :--- | :--- | :--- | :--- |
| `https://www.gorentls.com/` | 200 OK | 200 OK | **PASS** | Renders without errors. |
| `https://www.gorentls.com/about` | 200 OK | 200 OK | **PASS** | Company history and core brand details. |
| `https://www.gorentls.com/contact` | 200 OK | 200 OK | **PASS** | Customer support and physical hubs info. |
| `https://www.gorentls.com/rent/cars/hyderabad` | 200 OK | 200 OK | **PASS** | Dynamic SSG category city landing page. |
| `https://www.gorentls.com/rent/bikes/hyderabad` | 200 OK | 200 OK | **PASS** | Dynamic SSG category city landing page. |
| `https://www.gorentls.com/owner` | 307 Redirect | 307 Redirect | **PASS** | Redirects to `/login` for unauthenticated sessions. |
| `https://www.gorentls.com/terms` | 200 OK | 200 OK | **PASS** | P2P Lease agreements and terms. |
| `https://www.gorentls.com/privacy` | 200 OK | 200 OK | **PASS** | Privacy policies page. |
| `https://www.gorentls.com/robots.txt` | 200 OK | 200 OK | **PASS** | Returns `text/plain` with correct rules. |
| `https://www.gorentls.com/sitemap.xml` | 200 OK | 200 OK | **PASS** | Returns `application/xml` sitemap tags. |
| `https://gorentls.com/` | 308 Permanent | 308 Redirect | **PASS** | Redirects to canonical `www.gorentls.com`. |

---

## 2. Browser Console & Hydration Verification

Audited the homepage and listings pages using Playwright automated browser tests.
* **Console Errors**: 0 uncaught exceptions on load.
* **Network Requests**: 0 failed (4xx/5xx) requests. All static assets, fonts, and API routes load cleanly.
* **Next.js Hydration Mismatch Warnings**: 0 hydration warnings or DOM mismatches. The server-rendered markup matches client DOM perfectly.
* **Image 404s**: Verified no broken placeholder or asset image links. All imagery served matches Unsplash/Supabase patterns.

---

## 3. Mobile Viewport & Accessibility Verification

Prior to this audit, above-the-fold tap targets on a 375px viewport (iPhone SE) failed accessibility criteria (under 44px height).

### 3.1 Hardened Accessibility Targets
We modified **[Navbar.tsx](file:///c:/Users/sunil/Downloads/gorentls/gorentals-frontend/src/components/layout/Navbar.tsx)** to expand the touch area of all mobile header elements:
* **"Sign in" link**: Upgraded from `py-2` to `py-3 min-h-[44px] flex items-center` (**PASS**).
* **"Get Started" button**: Upgraded from `py-2.5` to `py-3 min-h-[44px] flex items-center` (**PASS**).
* **Mobile Menu Toggle button**: Upgraded from `p-2` to `p-2.5 min-w-[44px] min-h-[44px] flex items-center justify-center` (**PASS**).

### 3.2 Viewport Constraints
* **Horizontal Overflow**: Tested on a 375px viewport. Standard document width resolves to 375px (`scrollWidth === innerWidth`), proving **zero horizontal scrolling or layout breaks**.
* **Listing Card Responsiveness**: The search listing grid adapts perfectly to a clean 1-column mobile stack. Cards display compact metadata (name, rating, city, daily price) cleanly.

---

## 4. Booking Flow Functional Audit

Tested the renting lifecycle steps using a pre-registered verified renter account (`jai220507@gmail.com`).

* **Step 1: Browse**: Logged-out users can browse listing detail pages cleanly with no console errors or auth failures.
* **Step 2: Sign-In**: Login form submits cleanly. Authenticated user receives cookies (`gorentals_token`) and redirects to `/dashboard` with 0 console warnings.
* **Step 3: Booking Checkout Page**: Direct access to `/checkout?item=94476989-248b-4f84-8f5c-a00fad94215c&start=2026-07-15&end=2026-07-17` loads successfully.
  * Price calculator computes: Daily Rent (`₹5,000`), GST 18% (`₹900`), and Platform Service Fee 5% (`₹250`).
  * Mismatch verified resolved: Frontend fee calculation reflects the standardized 5% rate to prevent user disputes.
* **Step 4: Sandbox & Gateway Verification**: 
  * Active mode resolves as `production_locked`.
  * Banners: `⚠️ PRODUCTION CHECKOUT LOCKED (COMPLIANCE GATED)` are visible.
  * The payment button renders as a disabled **"Payments Disabled"** button to block orders.

---

## 5. Security & Dependency Auditing

* **Method**: Native Package Vulnerability Audit (`npm audit`) & Static Analysis
* **Result**: Identified 13 vulnerabilities in frontend packages (8 moderate, 3 high, 2 critical).
  * Key findings: Axios proxy normalization SSRF (high), js-cookie prototype hijack (high), Next.js Server Components Denial of Service (high).
  * Mitigation actions: Upgrading Axios to >=1.16, js-cookie to >=3.0.6, and postcss to >=8.5.10 will resolve these dependency vulnerabilities without breaking changes.
  * Static Secrets Check: Manually verified all environment configuration patterns (`.env*`, `.gitignore`) and source scripts. No API secret tokens or private keys are exposed or tracked in git version history.

