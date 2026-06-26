# GoRentls Launch Test Plan

This document establishes the verification protocol required to certify GoRentls for launch.

---

## 1. Automated Build Verification

Run the following commands before code is merged:

### 1.1 Frontend Integrity
Verify type compliance:
```bash
cd gorentals-frontend
npx tsc --noEmit
```
Verify build output:
```bash
npm run build
```

### 1.2 Backend compilation
Verify Java compile:
```bash
cd GORENTALS
.\mvnw.cmd test-compile
```

---

## 2. Manual Checkout & Gating Protocol

Verify sandbox checkout flow:
1. Set `NEXT_PUBLIC_PAYMENTS_ENABLED=false` and `NEXT_PUBLIC_SANDBOX_MODE=true` in environment.
2. Sign in as renter user.
3. Browse a listing and select dates.
4. Click **Inspect Specifications** -> **Book Now** -> **Continue to Checkout**.
5. Check if the checkout screen displays **Sandbox Mode** banner.
6. Click **Pay**. Verify that:
   - Razorpay script load and iframe modal are bypassed.
   - Server action `createOrderAction` immediately issues a mock order ID (`mock_order_xxxx`).
   - Server action `confirmPaymentAction` updates booking state to `PENDING` and payment status to `CAPTURED`.
   - Browser redirects to `/payment/success`.
7. Verify that no real money transaction took place.

---

## 3. Edge Authentication Redirects (RBAC)

Validate edge security:
1. Clear all browser cookies.
2. Attempt to navigate directly to `/dashboard`. Verify redirect to `/login?clear=true&redirect=/dashboard`.
3. Sign in as a user with role `RENTER`.
4. Attempt to navigate directly to `/owner` or `/admin`. Verify redirect back to `/dashboard`.
5. Sign in as a user with role `OWNER`.
6. Attempt to navigate to `/admin`. Verify redirect back to `/dashboard`.

---

## 4. SEO & Local Landing Verification

Validate schema injection and indexing targets:
1. Render `/rent/bikes/hyderabad`. Verify that:
   - Canonical tag alternates are set to `https://www.gorentls.com/rent/bikes/hyderabad`.
   - Total text matches or exceeds 1000 words.
   - BreadcrumbList and LocalBusiness schema script tags are printed in the HTML document.
2. Render `/rent/bikes/mumbai`. Verify that:
   - `<meta name="robots" content="noindex, follow">` is injected in the document head.
