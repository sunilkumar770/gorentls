# Unified Audit Remediation Backlog — GoRentls

This backlog merges and deduplicates all findings from the Cloudflare Security Audit (`security-audit-findings.md`) and the DSH Structural Quality Review (`REVIEW.md`).

**Ordering Hierarchy**:
1. Critical Security items touching escrow and authentication
2. High Security items touching escrow, booking integrity, and admin access
3. Critical Quality items touching financial input validation and dependency hygiene
4. High / Medium / Low Security and Quality items

---

## Unified Backlog Table

| ID | Area | File | Severity | Description | Suggested Fix | Status |
|---|---|---|---|---|---|---|
| **SEC-01** | Security | `supabase/migrations/20260829180000_m1_security_and_database_remediation.sql` | Critical | `confirm_payment_and_booking` RPC is granted to `authenticated` role, allowing any user to confirm bookings without paying. | Revoke execute from PUBLIC, anon, and authenticated; grant execute strictly to service_role. | Fixed (Applied to Production DB) |
| **SEC-02** | Security | `supabase/migrations/20260520112455_rls_and_subscriptions.sql` | Critical | Permissive direct `INSERT` and `UPDATE` policies on `public.bookings` permit client-side mutation of financial and state columns. | Drop direct client write policies for authenticated; restrict writes to service_role and security definer RPCs. | Fixed (Applied to Production DB) |
| **SEC-03** | Security | `supabase/migrations/20260520112455_rls_and_subscriptions.sql` | Critical | Self-approval of owner KYC via unrestricted client UPDATE on `user_profiles.kyc_status` syncing to auth claims. | Add a BEFORE UPDATE trigger on `user_profiles` blocking non-admin/non-service_role updates to `kyc_status`. | Fixed (Applied to Production DB) |
| **SEC-04** | Security | `supabase/migrations/20260520112455_rls_and_subscriptions.sql` | High | Direct self-verification of bank accounts on `owner_payout_accounts` via permissive `FOR ALL` policy. | Add a BEFORE UPDATE trigger on `owner_payout_accounts` blocking non-admin updates to `status` and `verified_at`. | Fixed (Applied to Production DB) |
| **SEC-05** | Security | `gorentals-frontend/src/app/api/cron/expire-bookings/route.ts` | High | Authentication bypass on expire-bookings cron route via spoofable `User-Agent: vercel-cron` header check. | Remove User-Agent check; require constant-time `CRON_SECRET` bearer token validation. | Fixed |
| **SEC-06** | Security / Quality | `gorentals-frontend/src/app/api/webhooks/razorpay/route.ts` | High | Webhook line 111 exits early if `booking_status !== 'PENDING_PAYMENT'`, dropping captured `FINAL` and `SECURITY_DEPOSIT` payments. *(Deduplicated with QUAL-01)* | Update line 111 to only skip advance payments when already confirmed, or check whether payment ID already exists in `public.payments`. | Fixed |
| **SEC-07** | Security | `gorentals-frontend/src/app/actions/bookings.ts` | High | Booking date desync and intent hijacking: `pendingQuery` resumes previous booking without validating `start_date` and `end_date`. | Include `start_date` and `end_date` filters in `pendingQuery` before resuming. | Fixed |
| **QUAL-02** | Quality | `gorentals-frontend/src/app/api/owner/setup-fund-account/route.ts` | Critical | Missing input validation on financial banking API boundary: IFSC code regex and account digits not validated. | Add regex validation for Indian IFSC codes (`^[A-Z]{4}0[A-Z0-9]{6}$`) and 9–18 digit account numbers. | Fixed |
| **QUAL-03** | Quality | `gorentals-frontend/package.json` | Critical | Orphaned unused dependencies `@hookform/resolvers`, `react-hook-form`, `isomorphic-dompurify`, and `zod` inflate bundle and CVE surface. | Remove unused packages from `package.json`. | Fixed |
| **SEC-08** | Security | `gorentals-frontend/src/app/actions/team.ts` | Medium | Privilege escalation: Regular `ADMIN` is able to invite a user with `SUPER_ADMIN` role. | Enforce that only users with role `SUPER_ADMIN` can invite or promote to `SUPER_ADMIN`. | Fixed |
| **SEC-09** | Security | `gorentals-frontend/src/app/api/jobs/payout-engine/route.ts` | Medium | Non-constant-time comparison of `CRON_SECRET` across job endpoints susceptible to timing analysis. | Use `crypto.timingSafeEqual` with buffer length checks via `verifyCronSecret`. | Fixed |
| **QUAL-04** | Quality | `gorentals-frontend/src/app/(dashboard)/components/BookingCard.tsx` | High | Over 150 instances of untyped `: any` on core booking and profile domain models across UI and actions. | Replace `: any` with strongly-typed interfaces from `@/types`. | Fixed |
| **QUAL-05** | Quality | `gorentals-frontend/src/lib/date-utils.ts` | High | Duplicated date normalization logic across `date-utils.ts` and `dateIST.ts`. | Consolidate IST normalization into `dateIST.ts` and re-export. | Fixed |
| **QUAL-06** | Quality | `gorentals-frontend/src/app/api/webhooks/razorpay/route.ts` | High | Inconsistent HTTP error handling and response envelopes across API routes (plain text vs JSON). | Standardize API route error responses with structured JSON envelopes. | Fixed |
| **QUAL-07** | Quality | `gorentals-frontend/src/instrumentation.ts` | Medium | 23 active `console.log` invocations in production runtime code. | Replace with structured logger (`console.info`/`console.warn`) or remove. | Open |
| **QUAL-08** | Quality | `gorentals-frontend/src/middleware.ts` | Medium | Monolithic 509-line middleware managing CSP, rate limiting, kill-switch, JWT, SSR cookies, and RBAC. | Decompose middleware into modular pipeline stages. | Open |
| **QUAL-09** | Quality | `gorentals-frontend/package.json` | Medium | Unpinned caret ranges on major framework dependencies (`next`, `typescript`, `eslint`). | Pin major dependencies or enforce immutable lockfile in CI. | Open |
| **QUAL-10** | Quality | `gorentals-frontend/src/app/(auth)/forgot-password/page.tsx` | Low | Dead development bypass link logic in `handleDevBypassLink` (`serverRes.link` branch). | Clean up dead branch and unused bypass state. | Open |
| **QUAL-11** | Quality | `gorentals-frontend/package.json` | Low | Type definition package `@types/js-cookie` placed in runtime `dependencies` instead of `devDependencies`. | Move `@types/js-cookie` to `devDependencies`. | Fixed |
| **SEC-10** | Security | `gorentals-frontend/src/app/(dashboard)/dashboard/messages/[conversationId]/page.tsx` | Low | Messaging Thread IDOR hypothesis: Can User A read User B's conversation by guessing UUID? | Disproved via Server Component `getConversation` auth check and PostgreSQL RLS subquery policies. | Rejected-False-Positive |
