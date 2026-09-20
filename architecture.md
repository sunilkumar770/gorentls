# System Architecture & Threat Model — GoRentls

## 1. Overview
GoRentls is a peer-to-peer equipment and vehicle rental marketplace built on:
- **Frontend / Fullstack API**: Next.js 16 (App Router), React 19, TypeScript, TailwindCSS, hosted on Vercel.
- **Backend / Database**: Supabase PostgreSQL with PostgREST, Supabase Auth, Row Level Security (RLS), and database triggers.
- **Payment Processing**: Razorpay Gateway (orders, payments, signatures) and RazorpayX (fund accounts, automated vendor payouts).
- **Background Jobs / Schedulers**: Next.js API route workers (`/api/jobs/*`, `/api/cron/*`) triggered via Vercel Cron and `pg_cron`.

---

## 2. Trust Boundaries & Input Surfaces

### Boundary 1: Public Internet to Next.js Frontend & API Routes
- **Inputs**: HTTP requests to public pages (`/`, `/listings/[id]`, `/stores/[id]`, etc.) and API routes (`/api/payments/quote`, `/api/webhooks/razorpay`, `/api/cron/*`, `/api/maps/*`, `/api/location/*`).
- **Controls**:
  - `src/middleware.ts` sets Content Security Policy (CSP nonce), rate limits sensitive endpoints (`/login`, `/signup`, `/api/payments`), strips client spoof headers (`x-user-id`, `x-user-role`), and validates `gorentals_token` / Supabase auth cookies.
  - Razorpay Webhook (`/api/webhooks/razorpay`) verifies HMAC-SHA256 signature using `crypto.timingSafeEqual` with primary and secondary secrets.
  - Server Actions (`src/app/actions/*`) validate authentication via JWT decoding (`verifyAndParseToken`) and server cookies.

### Boundary 2: Next.js Server to Supabase PostgreSQL (PostgREST & RPC)
- **Inputs**: Supabase client queries using either:
  1. `getSupabaseServerClient(token)` / `createServerSupabaseClient()`: uses the user's JWT token, subjected to database Row Level Security (RLS).
  2. `getSupabaseAdminClient()`: uses `SUPABASE_SERVICE_ROLE_KEY`, bypassing RLS for privileged internal workflows (escrow settlement, ledger posting, KYC approval).
- **Controls**:
  - Row Level Security (RLS) on all public schema tables.
  - Security Definer stored procedures (`create_booking_transaction`, `confirm_payment_and_booking`, `transition_booking_status`, `process_payout_split`, `process_refund_split`).
  - Database triggers (`trg_sync_booking_status_column`, `trg_prevent_booking_overlap`, `trg_protect_user_role_update`, `trg_protect_kyc_status_update`, `trg_sync_claims_on_profiles`).

### Boundary 3: Next.js Server to Third-Party Financial APIs (Razorpay / RazorpayX)
- **Inputs**:
  - Razorpay Order creation (`rzp.orders.create` in `createOrderAction`).
  - Razorpay Payment verification (`rzp.payments.fetch` in `confirmPaymentAction`).
  - RazorpayX Contact and Fund Account creation (`/v1/contacts`, `/v1/fund_accounts` in `setup-fund-account` and `admin/kyc-approve`).
  - RazorpayX Payout execution (`/v1/payouts` in `jobs/payout-engine`).
- **Controls**:
  - API key secret authentication with Razorpay Basic Auth.
  - Environment validation (`validateEnv`) checking live vs test mode and preventing mock IDs in production.
  - Idempotency tracking via `webhook_events` and database unique constraints.

---

## 3. Data Flow Diagrams

### A. Escrow & Booking Lifecycle
```
[Renter] -> POST /api/payments/quote
  ↳ Validates dates (IST), conflicts, deposit, calculate pricing
  ↳ Inserts booking_intents (draft)
[Renter] -> createBookingAction
  ↳ Validates listing availability & self-booking guard
  ↳ Calls RPC create_booking_transaction (with advisory lock & FOR UPDATE)
  ↳ Inserts booking in PENDING_PAYMENT status
[Renter] -> createOrderAction
  ↳ Creates Razorpay Order (notes: booking_id, payment_kind)
[Renter Browser] -> Completes payment on Razorpay modal
  ↳ POST /api/razorpay/callback OR Webhook payment.captured
  ↳ Verifies HMAC SHA-256 signature
  ↳ RPC confirm_payment_and_booking:
      - Inserts payment record
      - Splits ledger entries (BANK_SETTLEMENT, RENTER_ESCROW, SECURITY_HOLD)
      - Updates booking: escrow_status = ADVANCE_HELD, status = CONFIRMED/PENDING
```

### B. Handover, Return & Payout
```
[Owner] -> handoverBookingAction -> RPC transition_booking_status('IN_USE')
[Renter/Owner] -> ownerReturnBookingAction -> RPC transition_booking_status('RETURNED')
  ↳ Starts 24-hour dispute window
[Cron Job] -> POST /api/jobs/payout-engine
  ↳ Verifies CRON_SECRET
  ↳ Finds RETURNED bookings past dispute window
  ↳ Calls RPC process_payout_split -> enqueues RazorpayX payout
```

---

## 4. Primary Attack Surfaces & Risk Areas
1. **Direct PostgREST RPC Abuse**: Bypassing server actions to call security definer functions directly if execute privileges are granted to `authenticated` or `public`.
2. **Permissive Table RLS on Core Financial / Identity Tables**: Bypassing server validation if `INSERT` or `UPDATE` policies exist for `authenticated` users without column or trigger restrictions.
3. **Cron / Job Endpoint Spoofing**: Invocations of scheduled tasks without verified cryptographic secret tokens.
4. **Race Conditions in State Transitions**: Double-booking or double-cancelling without transactional locks.
