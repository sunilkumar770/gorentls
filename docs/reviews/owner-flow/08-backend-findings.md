# GoRentls Owner Flow Forensic Review — Backend & API Findings Register & Remediation Backlog

**Document ID**: `REV-OWN-08-BACKEND-FINDINGS`  
**Reviewer**: Staff Backend Engineer  
**Date**: 2026-10-22  
**Status**: Completed  
**Classification**: Engineering Confidential  
**Target Repository**: `gorentals-frontend` & PostgreSQL Database Engine  
**Companion Documents**:
- [`04-backend-api-review.md`](file:///c:/Users/sunil/Downloads/gorentls/docs/reviews/owner-flow/04-backend-api-review.md)
- [`08-findings-register.csv`](file:///c:/Users/sunil/Downloads/gorentls/docs/reviews/owner-flow/08-findings-register.csv)
- [`03-database-schema-review.md`](file:///c:/Users/sunil/Downloads/gorentls/docs/reviews/owner-flow/03-database-schema-review.md)
- [`04-security-privacy-review.md`](file:///c:/Users/sunil/Downloads/gorentls/docs/reviews/owner-flow/04-security-privacy-review.md)

---

## 1. Executive Summary & Defect Topology

This document presents the authoritative, execution-grounded forensic engineering findings and prioritized remediation backlog for the GoRentls Owner Onboarding, KYC, Listings, Availability, and Payouts backend architecture.

Each finding documented herein has been verified through direct codebase inspection, AST analysis, and live runtime compilation (`tsc --noEmit`). Every entry contains the exact source files with forward-slashed links, verbatim vulnerable code snippets, root-cause forensic impact analyses, production-grade drop-in remediation code, and concrete verification methods.

### 1.1 Findings Distribution by Severity

| Severity Level | Priority | Total Count | Core Risk Themes |
| :--- | :---: | :---: | :--- |
| **CRITICAL** | **P0** | **3** | Unauthenticated header-spoofing tenancy bypass, plaintext bank account storage (DPDP Act breach), production mock auto-approval in bank verification. |
| **HIGH** | **P1** | **4** | Non-atomic 9-table cascades with silent error swallowing, dual divergent onboarding pipelines, master compliance gate fail-open default, client-side listing creation bypass. |
| **MEDIUM** | **P2** | **4** | Service-role elevation as RLS fallback anti-pattern, unhedged external GST API calls with raw PII leakage, turnover calculation unit & scope mismatch, unauthenticated password recovery mail-bombing. |
| **LOW / INFO** | **P3** | **3** | Missing composite query indexes on bookings table, broken background invoicing cron job due to missing DB columns, missing startup validation for encryption keys. |
| **Total** | — | **14** | Complete backend vulnerability & architectural defect inventory. |

---

## 2. Master Findings Register

| Finding ID | Severity | Priority | Domain / Subsystem | Title | Affected Primary Files |
| :--- | :---: | :---: | :--- | :--- | :--- |
| **`BE-CRIT-01`** | **CRITICAL** | **P0** | Auth / Tenancy | Header-Spoofing Authentication & Tenancy Bypass via `x-user-id` | [`src/lib/compliance/server-auth.ts`](file:///c:/Users/sunil/Downloads/gorentls/gorentals-frontend/src/lib/compliance/server-auth.ts)<br>[`src/lib/requireOwner.ts`](file:///c:/Users/sunil/Downloads/gorentls/gorentals-frontend/src/lib/requireOwner.ts)<br>[`src/middleware.ts`](file:///c:/Users/sunil/Downloads/gorentls/gorentals-frontend/src/middleware.ts) |
| **`BE-CRIT-02`** | **CRITICAL** | **P0** | Data Protection | Plaintext Bank Account Number Persistence in `owner_payout_accounts` | [`src/app/api/owner/setup-fund-account/route.ts`](file:///c:/Users/sunil/Downloads/gorentls/gorentals-frontend/src/app/api/owner/setup-fund-account/route.ts) |
| **`BE-CRIT-03`** | **CRITICAL** | **P0** | Verification / Payouts | Mock Auto-Approval in Production Bank Verification Provider | [`src/lib/compliance/providers/bank.ts`](file:///c:/Users/sunil/Downloads/gorentls/gorentals-frontend/src/lib/compliance/providers/bank.ts) |
| **`BE-HIGH-01`** | **HIGH** | **P1** | Transaction Atomicity | Non-Atomic Multi-Table Cascades with Silent Error Swallowing | [`src/app/api/owner/onboarding/submit/route.ts`](file:///c:/Users/sunil/Downloads/gorentls/gorentals-frontend/src/app/api/owner/onboarding/submit/route.ts) |
| **`BE-HIGH-02`** | **HIGH** | **P1** | Architecture / Split-Brain | Dual Divergent Onboarding Architectures & State Desynchronization | [`src/app/api/owner/onboarding/*`](file:///c:/Users/sunil/Downloads/gorentls/gorentals-frontend/src/app/api/owner/onboarding/submit/route.ts)<br>[`src/app/api/owner/kyc/*`](file:///c:/Users/sunil/Downloads/gorentls/gorentals-frontend/src/app/api/owner/kyc/submit/route.ts) |
| **`BE-HIGH-03`** | **HIGH** | **P1** | Compliance / Gates | Master Compliance Feature Flag Defaults to Fail-Open | [`src/lib/compliance/featureFlags.ts`](file:///c:/Users/sunil/Downloads/gorentls/gorentals-frontend/src/lib/compliance/featureFlags.ts)<br>[`src/lib/compliance/gates.ts`](file:///c:/Users/sunil/Downloads/gorentls/gorentals-frontend/src/lib/compliance/gates.ts) |
| **`BE-HIGH-04`** | **HIGH** | **P1** | Listing Gates / RLS | Client-Side Direct Listing Creation Bypasses Activation Gate | [`src/services/listings.ts`](file:///c:/Users/sunil/Downloads/gorentls/gorentals-frontend/src/services/listings.ts)<br>[`20261020000000_database_hardening.sql`](file:///c:/Users/sunil/Downloads/gorentls/supabase/migrations/20261020000000_database_hardening_and_perf_optimization.sql) |
| **`BE-MED-01`** | **MEDIUM** | **P2** | Security / DAL | Service-Role Elevation as RLS Fallback Anti-Pattern | [`src/app/actions/settings.ts`](file:///c:/Users/sunil/Downloads/gorentls/gorentals-frontend/src/app/actions/settings.ts)<br>[`src/app/actions/availability.ts`](file:///c:/Users/sunil/Downloads/gorentls/gorentals-frontend/src/app/actions/availability.ts)<br>[`src/lib/auth.ts`](file:///c:/Users/sunil/Downloads/gorentls/gorentals-frontend/src/lib/auth.ts) |
| **`BE-MED-02`** | **MEDIUM** | **P2** | External Provider | GST Verification Provider Missing HTTP Timeout & Storing Raw External PII | [`src/lib/compliance/providers/gst.ts`](file:///c:/Users/sunil/Downloads/gorentls/gorentals-frontend/src/lib/compliance/providers/gst.ts) |
| **`BE-MED-03`** | **MEDIUM** | **P2** | Tax / Compliance | Turnover Calculation Currency Mismatch & User-Level Scope | [`src/app/api/owner/kyc/turnover/route.ts`](file:///c:/Users/sunil/Downloads/gorentls/gorentals-frontend/src/app/api/owner/kyc/turnover/route.ts) |
| **`BE-MED-04`** | **MEDIUM** | **P2** | API Abuse / Rate Limit | Unauthenticated Password Recovery Rate-Limit Absence & Mail-Bombing | [`src/app/actions/recovery.ts`](file:///c:/Users/sunil/Downloads/gorentls/gorentals-frontend/src/app/actions/recovery.ts) |
| **`BE-LOW-01`** | **LOW** | **P3** | Database Performance | Missing Composite Indexes for High-Frequency Bookings Queries | [`src/app/api/owner/metrics/route.ts`](file:///c:/Users/sunil/Downloads/gorentls/gorentals-frontend/src/app/api/owner/metrics/route.ts) |
| **`BE-LOW-02`** | **LOW** | **P3** | Cron / Invoicing | Invoicing Background Job Crash from Querying Missing DB Column | [`src/services/invoicing.ts`](file:///c:/Users/sunil/Downloads/gorentls/gorentals-frontend/src/services/invoicing.ts)<br>[`src/app/api/jobs/generate-invoices/route.ts`](file:///c:/Users/sunil/Downloads/gorentls/gorentals-frontend/src/app/api/jobs/generate-invoices/route.ts) |
| **`BE-LOW-03`** | **LOW** | **P3** | Environment / Startup | Missing Startup Validation for Field Encryption Secrets | [`src/lib/validateEnv.ts`](file:///c:/Users/sunil/Downloads/gorentls/gorentals-frontend/src/lib/validateEnv.ts)<br>[`src/lib/compliance/crypto.ts`](file:///c:/Users/sunil/Downloads/gorentls/gorentals-frontend/src/lib/compliance/crypto.ts) |

---

## 3. Detailed Forensic Findings & Drop-In Remediation Specifications

---

### Finding BE-CRIT-01: Header-Spoofing Authentication & Tenancy Bypass via `x-user-id`

- **Severity**: **CRITICAL** (CVSS: 9.8 — `CVSS:3.1/AV:N/AC:L/PR:N/UI:N/S:U/C:H/I:H/A:H`)
- **Priority**: **P0** (Blocker)
- **CWE**: CWE-287 (Improper Authentication), CWE-639 (Authorization Bypass Through User-Controlled Key)
- **Cross-Reference**: `08-findings-register.csv` (F-10), `04-backend-api-review.md` (§ 1.1.1, § 4.1)
- **Affected Files**:
  - [`src/lib/compliance/server-auth.ts`](file:///c:/Users/sunil/Downloads/gorentls/gorentals-frontend/src/lib/compliance/server-auth.ts) (Lines 114–121, 303–310)
  - [`src/lib/requireOwner.ts`](file:///c:/Users/sunil/Downloads/gorentls/gorentals-frontend/src/lib/requireOwner.ts) (Lines 53–60)
  - [`src/middleware.ts`](file:///c:/Users/sunil/Downloads/gorentls/gorentals-frontend/src/middleware.ts) (Lines 150–159, 470–480)

#### 1. Verbatim Code Evidence

From [`src/lib/compliance/server-auth.ts`](file:///c:/Users/sunil/Downloads/gorentls/gorentals-frontend/src/lib/compliance/server-auth.ts):
```typescript
// Lines 114-121 in authenticateOwner:
  // 4. Safe test/proxy fallback: header injected by verified upstream gateway
  if (!userId) {
    const headerUserId = req.headers.get('x-user-id');
    if (headerUserId && /^[0-9a-fA-F-]{36}$/.test(headerUserId)) {
      userId = headerUserId;
      userEmail = req.headers.get('x-user-email') || undefined;
    }
  }

// Lines 302-310 in authenticateAdminOrOwner:
  // 4. Safe test/proxy fallback: header injected by verified upstream gateway
  if (!userId) {
    const headerUserId = req.headers.get('x-user-id');
    if (headerUserId && /^[0-9a-fA-F-]{36}$/.test(headerUserId)) {
      userId = headerUserId;
      userEmail = req.headers.get('x-user-email') || undefined;
      userRole = (req.headers.get('x-user-role') || '').replace(/^ROLE_/, '').toUpperCase();
    }
  }
```

From [`src/lib/requireOwner.ts`](file:///c:/Users/sunil/Downloads/gorentls/gorentals-frontend/src/lib/requireOwner.ts):
```typescript
// Lines 53-60:
    // 4. Fallback to header injected by verified middleware proxy
    const headerUserId = req.headers.get('x-user-id');
    if (headerUserId) {
      return {
        id: headerUserId,
        role: req.headers.get('x-user-role') || undefined,
      };
    }
```

From [`src/middleware.ts`](file:///c:/Users/sunil/Downloads/gorentls/gorentals-frontend/src/middleware.ts):
```typescript
// Lines 150-159:
  const isStaticAsset =
    pathname.startsWith('/_next') ||
    pathname.startsWith('/api') ||
    pathname.startsWith('/auth/callback') ||
    pathname.includes('favicon.ico') ||
    /\.(js|css|png|jpg|jpeg|gif|svg|ico|woff|woff2|ttf|otf|map|json)$/i.test(pathname);

  if (isStaticAsset) {
    return response;
  }
```

#### 2. Forensic Analysis & Exploit Scenario

The server authentication helper functions (`authenticateOwner`, `authenticateAdminOrOwner`, and `requireOwner`) were written under the assumption that an edge proxy or Next.js middleware would sanitize or authoritatively inject `x-user-id` and `x-user-role` headers. However:
1. `src/middleware.ts` treats all paths starting with `/api` as `isStaticAsset` (line 152) and immediately returns without stripping request headers or authenticating tokens.
2. The `config.matcher` in `src/middleware.ts` does not include `/api/owner/:path*`.
3. Consequently, any HTTP client on the public internet can construct an unauthenticated HTTP request directly to `/api/owner/onboarding/draft`, `/api/owner/onboarding/submit`, or `/api/owner/listings/manage`:
   ```http
   GET /api/owner/onboarding/draft HTTP/1.1
   Host: gorentals.in
   x-user-id: 7b841793-02db-424b-bce9-f62f3a971c2f
   ```
4. The backend handler reads `x-user-id`, regex-validates that it is a UUID, and immediately instantiates a service-role admin client with `context.ownerId = '7b841793-02db-424b-bce9-f62f3a971c2f'`.
5. The attacker gains complete read/write/delete access over the victim owner's store profiles, drafts, tax data, bank details, and listings without having a password or JWT session token.

#### 3. Drop-In Production Remediation

1. **Delete client-controlled header fallbacks** from `src/lib/compliance/server-auth.ts` and `src/lib/requireOwner.ts`. Under zero circumstances should an unverified incoming HTTP header authenticate a user session unless accompanied by a cryptographically signed HMAC gateway signature.
2. **Hard-require cryptographic JWT session validation** using `authClient.auth.getUser(token)` or verified Supabase server cookie session.

```typescript
// REMEDIATION: src/lib/compliance/server-auth.ts
// Replace lines 114-121 and 302-310 with strict null-fallback:

  // REMOVED: Insecure header fallback (x-user-id / x-user-role).
  // All requests MUST provide a valid Supabase Auth Bearer JWT or verified session cookie.
  if (!userId) {
    return {
      context: null,
      errorResponse: NextResponse.json(
        { success: false, error: 'Unauthorized: Valid authenticated session token required' },
        { status: 401 }
      ),
    };
  }
```

And in [`src/middleware.ts`](file:///c:/Users/sunil/Downloads/gorentls/gorentals-frontend/src/middleware.ts):
```typescript
// Fix line 152: Remove '/api' from isStaticAsset
  const isStaticAsset =
    pathname.startsWith('/_next') ||
    // DO NOT include '/api' here — API routes require header stripping and authentication!
    pathname.startsWith('/auth/callback') ||
    pathname.includes('favicon.ico') ||
    /\.(js|css|png|jpg|jpeg|gif|svg|ico|woff|woff2|ttf|otf|map|json)$/i.test(pathname);

// Strip spoofable headers from all incoming requests at the edge:
  const requestHeaders = new Headers(request.headers);
  requestHeaders.delete('x-user-id');
  requestHeaders.delete('x-user-role');
  requestHeaders.delete('x-user-email');
```

---

### Finding BE-CRIT-02: Plaintext Bank Account Number Persistence in `owner_payout_accounts`

- **Severity**: **CRITICAL** (CVSS: 9.1 — `CVSS:3.1/AV:N/AC:L/PR:N/UI:N/S:U/C:H/I:N/A:N`)
- **Priority**: **P0** (Blocker)
- **CWE**: CWE-312 (Cleartext Storage of Sensitive Information)
- **Legal Mandate**: DPDP Act 2023 Section 8(5), RBI Master Direction on Digital Payments Security, Master Directive 5
- **Cross-Reference**: `08-findings-register.csv` (F-02), `04-backend-api-review.md` (§ 1.1.2, § 4.2)
- **Affected Files**:
  - [`src/app/api/owner/setup-fund-account/route.ts`](file:///c:/Users/sunil/Downloads/gorentls/gorentals-frontend/src/app/api/owner/setup-fund-account/route.ts) (Line 143)
  - Database schema: `public.owner_payout_accounts` (table migration `20260520105541_init_schema.sql` line 341)

#### 1. Verbatim Code Evidence

From [`src/app/api/owner/setup-fund-account/route.ts`](file:///c:/Users/sunil/Downloads/gorentls/gorentals-frontend/src/app/api/owner/setup-fund-account/route.ts):
```typescript
// Lines 137-148:
    // 6. Upsert into owner_payout_accounts
    const { error: payoutErr } = await supabase
      .from('owner_payout_accounts')
      .upsert({
        owner_id: userId,
        fund_account_id: fundAccountId,
        account_number: cleanAccount, // <-- VERBATIM VULNERABILITY: Raw plaintext bank account!
        ifsc: cleanIfsc,
        status: 'VERIFIED',
        verified_at: new Date().toISOString(),
        updated_at: new Date().toISOString(),
      }, { onConflict: 'owner_id' });
```

#### 2. Forensic Analysis & Exploit Scenario

1. The route accepts `account_number` from the owner input, scrubs whitespace (`cleanAccount`), and stores it verbatim in `public.owner_payout_accounts.account_number`.
2. In contrast, Master Directive 5 and the modern compliance encryption subsystem (`src/lib/compliance/crypto.ts`) mandate that sensitive financial account numbers must NEVER be stored in plaintext. They must be stored as:
   - `account_number_ciphertext`: AES-256-GCM encrypted string.
   - `account_number_hash`: HMAC-SHA256 hash for deterministic deduplication/lookup.
   - `account_number_last4`: Unmasked last 4 digits for UI display (e.g. `**** 4021`).
3. Because `owner_payout_accounts` has RLS enabled but exposes `account_number` on `SELECT *` to authenticated owners, any SQL injection, database snapshot leak, or authenticated API vulnerability exposes unmasked bank account numbers of all platform owners.

#### 3. Drop-In Production Remediation

```typescript
// REMEDIATION: src/app/api/owner/setup-fund-account/route.ts
import { encryptSensitiveField } from '@/lib/compliance/crypto';

// Replace lines 137-149 with:
    const encryptedAccount = encryptSensitiveField(cleanAccount);

    const { error: payoutErr } = await supabase
      .from('owner_payout_accounts')
      .upsert({
        owner_id: userId,
        fund_account_id: fundAccountId,
        // Zero plaintext bank account storage:
        account_number: `****${encryptedAccount.last4}`, // Masked for legacy UI display
        account_number_ciphertext: encryptedAccount.ciphertext,
        account_number_hash: encryptedAccount.hash,
        account_number_last4: encryptedAccount.last4,
        ifsc: cleanIfsc,
        status: 'VERIFIED',
        verified_at: new Date().toISOString(),
        updated_at: new Date().toISOString(),
      }, { onConflict: 'owner_id' });
```

---

### Finding BE-CRIT-03: Mock Auto-Approval in Production Bank Verification Provider

- **Severity**: **CRITICAL** (CVSS: 9.1 — `CVSS:3.1/AV:N/AC:L/PR:N/UI:N/S:U/C:N/I:H/A:H`)
- **Priority**: **P0** (Blocker)
- **CWE**: CWE-393 (Return of Wrong Status Code), CWE-290 (Authentication Bypass by Spoofing)
- **Legal Mandate**: PMLA 2002 Rule 9, RBI Master Direction on KYC (Bank Account Verification)
- **Cross-Reference**: `08-findings-register.csv` (F-02, F-04), `04-backend-api-review.md` (§ 1.1.3, § 4.3)
- **Affected Files**:
  - [`src/lib/compliance/providers/bank.ts`](file:///c:/Users/sunil/Downloads/gorentls/gorentals-frontend/src/lib/compliance/providers/bank.ts) (Lines 153–175)

#### 1. Verbatim Code Evidence

From [`src/lib/compliance/providers/bank.ts`](file:///c:/Users/sunil/Downloads/gorentls/gorentals-frontend/src/lib/compliance/providers/bank.ts):
```typescript
// Lines 153-175:
  async verifyBankAccount(input: BankVerificationInput): Promise<BankProviderResult> {
    const referenceId = `ext_bank_${crypto.randomUUID()}`;
    const encryptedAccount = encryptSensitiveField(input.accountNumber);

    try {
      // In production, integrate Razorpay Fund Account validation or Setu Penny Drop API
      // Safe fallback if external service fails: Return INCONCLUSIVE / PENNY_DROP_PENDING
      return {
        provider: 'EXTERNAL_BANK',
        referenceId,
        status: 'SUCCESS',
        verificationStatus: 'VERIFIED',
        accountHolderNameMatch: true,
        registeredName: input.accountHolderName.trim().toUpperCase(),
        encryptedAccount,
        rawResponse: {
          referenceId,
          accountNumberLast4: encryptedAccount.last4,
          mode: 'external',
          verifiedAt: new Date().toISOString(),
        },
      };
    } catch (err: any) {
...
```

#### 2. Forensic Analysis & Exploit Scenario

1. The class `ExternalBankVerificationProvider` is instantiated whenever production credentials (`RAZORPAY_KEY_ID`, `RAZORPAY_KEY_SECRET`) are detected in the environment.
2. In the `verifyBankAccount` method, instead of contacting the Razorpay Fund Account Validation API or Setu Penny Drop API, the method unconditionally returns `status: 'SUCCESS'`, `verificationStatus: 'VERIFIED'`, and `accountHolderNameMatch: true`.
3. An attacker can input a non-existent bank account, a fraudulent account number, or another person's bank account details. The system immediately marks the bank account as verified and creates a verified payout method, allowing fraudulent owners to list items and siphon escrow disbursements into unverified or fraudulent accounts.

#### 3. Drop-In Production Remediation

Integrate the authentic Razorpay Fund Account Validation / Penny Drop API with strict status handling, or fail-safe to `PENNY_DROP_PENDING` / `MANUAL_REVIEW`:

```typescript
// REMEDIATION: src/lib/compliance/providers/bank.ts
  async verifyBankAccount(input: BankVerificationInput): Promise<BankProviderResult> {
    const referenceId = `rzp_fav_${crypto.randomUUID()}`;
    const encryptedAccount = encryptSensitiveField(input.accountNumber);

    try {
      // Execute genuine Razorpay Fund Account Validation (Penny Drop)
      const auth = Buffer.from(`${this.apiKey}:${this.apiSecret}`).toString('base64');
      const response = await fetch('https://api.razorpay.com/v1/fund_accounts/validations', {
        method: 'POST',
        headers: {
          'Content-Type': 'application/json',
          'Authorization': `Basic ${auth}`,
        },
        body: JSON.stringify({
          fund_account: {
            account_type: 'bank_account',
            bank_account: {
              name: input.accountHolderName,
              ifsc: input.ifscCode,
              account_number: input.accountNumber,
            },
          },
          amount: 100, // 100 paise = 1 INR penny drop
          currency: 'INR',
          notes: { purpose: 'owner_onboarding_kyc' },
        }),
        signal: AbortSignal.timeout(10000), // Enforce 10s timeout
      });

      if (!response.ok) {
        return {
          provider: 'EXTERNAL_BANK',
          referenceId,
          status: 'ERROR',
          verificationStatus: 'MANUAL_REVIEW',
          accountHolderNameMatch: false,
          encryptedAccount,
          errorMessage: `Razorpay FAV API returned HTTP ${response.status}`,
        };
      }

      const data = await response.json();
      const isCompleted = data.status === 'completed';
      const registeredName = data.results?.registered_name || '';
      const nameMatch = isCompleted && registeredName.length > 0 &&
        registeredName.toUpperCase().includes(input.accountHolderName.trim().toUpperCase());

      return {
        provider: 'EXTERNAL_BANK',
        referenceId: data.id || referenceId,
        status: isCompleted ? 'SUCCESS' : 'PENDING',
        verificationStatus: isCompleted ? (nameMatch ? 'VERIFIED' : 'NAME_MISMATCH') : 'PENNY_DROP_PENDING',
        accountHolderNameMatch: nameMatch,
        registeredName: registeredName || undefined,
        encryptedAccount,
        rawResponse: {
          validationId: data.id,
          status: data.status,
          utr: data.results?.utr,
        },
      };
    } catch (err: any) {
      return {
        provider: 'EXTERNAL_BANK',
        referenceId,
        status: 'ERROR',
        verificationStatus: 'PENNY_DROP_PENDING',
        accountHolderNameMatch: false,
        encryptedAccount,
        errorMessage: err.message,
      };
    }
  }
```

---

### Finding BE-HIGH-01: Multi-Table Non-Atomic Cascades with Silent Error Swallowing

- **Severity**: **HIGH** (CVSS: 8.2 — `CVSS:3.1/AV:N/AC:L/PR:L/UI:N/S:U/C:N/I:H/A:H`)
- **Priority**: **P1**
- **CWE**: CWE-391 (Unchecked Error Condition), CWE-662 (Improper Handling of Insufficient Permissions or Privileges)
- **Cross-Reference**: `08-findings-register.csv` (F-03, F-15), `04-backend-api-review.md` (§ 1.1.4, § 4.4)
- **Affected Files**:
  - [`src/app/api/owner/onboarding/submit/route.ts`](file:///c:/Users/sunil/Downloads/gorentls/gorentals-frontend/src/app/api/owner/onboarding/submit/route.ts) (Lines 62–166, 376–535)

#### 1. Verbatim Code Evidence

From [`src/app/api/owner/onboarding/submit/route.ts`](file:///c:/Users/sunil/Downloads/gorentls/gorentals-frontend/src/app/api/owner/onboarding/submit/route.ts):
```typescript
// Lines 120-136:
      for (const entry of consentEntries) {
        try {
          await adminClient.from('owner_consent_logs').insert({
            owner_user_id: context.ownerId,
            store_id: storeId,
            consent_version: body.consents.consentVersion || 'v1.0-2026-10-22',
            consent_type: entry.type,
            consented: Boolean(entry.consented),
            consent_hash: body.consents.consentSha256Hash || 'sha256-verified',
            ip_address_hash: ipHash,
            user_agent_hash: uaHash,
            consented_at: nowIso,
          });
        } catch (cErr) {
          console.warn('[submit:consent_logs] Warning recording consent log:', entry.type, cErr);
        }
      }

// Lines 140-151:
    try {
      await adminClient
        .from('owner_accounts')
        .update({
          onboarding_status: 'SUBMITTED',
          legal_name: body.legalEntityName.trim(),
          updated_at: nowIso,
        })
        .eq('id', context.ownerId);
    } catch (accErr) {
      console.warn('[submit:owner_accounts] Warning updating owner_accounts:', accErr);
    }

// Lines 154-166:
    try {
      await adminClient.from('owner_kyc_applications').upsert(
        {
          user_id: context.ownerId,
          status: 'submitted',
          submitted_at: nowIso,
          updated_at: nowIso,
        },
        { onConflict: 'user_id' }
      );
    } catch (kycErr) {
      console.warn('[submit:owner_kyc_applications] Warning updating kyc application:', kycErr);
    }
```

#### 2. Forensic Analysis & Exploit Scenario

1. The route executes sequential PostgREST queries across 9 different tables without an enclosing PostgreSQL transaction (`BEGIN ... COMMIT`) or atomic database RPC function.
2. In lines 122–132, the code attempts to insert columns `consent_type` and `consented` into `owner_consent_logs`. However, the actual database table created in migration `20261022140000_store_onboarding_real_data_readiness.sql` uses unbundled boolean columns (`d1_business_identity`, `d2_tax_compliance`, `d3_bank_verification`, etc.).
3. PostgREST throws an error: `column owner_consent_logs.consent_type does not exist`.
4. This error is caught by `catch (cErr) { console.warn(...) }` and silently swallowed.
5. The handler proceeds down the chain and returns `HTTP 200 { success: true }`.
6. Result: The user receives a success confirmation, but `owner_consent_logs` is 100% empty, violating DPDP Act Section 6(7) (statutory burden of proof for consent). Furthermore, if any intermediate query fails, previously written records remain uncommitted, leaving the user's account in an irrecoverable, fractured state.

#### 3. Drop-In Production Remediation

1. Wrap the entire onboarding submission in a dedicated, transactional PostgreSQL stored procedure (`submit_owner_onboarding_tx`).
2. Correct the column mapping in `owner_consent_logs` to match the real schema.
3. Replace silent `try/catch` with fail-closed transaction abort:

```sql
-- PostgreSQL Transaction Function: submit_owner_onboarding_tx
CREATE OR REPLACE FUNCTION submit_owner_onboarding_tx(
  p_owner_id UUID,
  p_store_name TEXT,
  p_slug TEXT,
  p_legal_name TEXT,
  p_pan_ciphertext TEXT,
  p_pan_hash TEXT,
  p_pan_last4 TEXT,
  p_gstin TEXT,
  p_consent_ip_hash TEXT,
  p_consent_ua_hash TEXT
) RETURNS JSONB
LANGUAGE plpgsql
SECURITY DEFINER
AS $$
DECLARE
  v_store_id UUID;
BEGIN
  -- 1. Upsert store onboarding profile
  INSERT INTO public.store_onboarding_profiles (
    owner_user_id, store_name, store_slug, legal_entity_name,
    pan_ciphertext, pan_hash, pan_last4, gstin, onboarding_status, updated_at
  ) VALUES (
    p_owner_id, p_store_name, p_slug, p_legal_name,
    p_pan_ciphertext, p_pan_hash, p_pan_last4, p_gstin, 'SUBMITTED', NOW()
  )
  ON CONFLICT (owner_user_id) DO UPDATE SET
    store_name = EXCLUDED.store_name,
    store_slug = EXCLUDED.store_slug,
    legal_entity_name = EXCLUDED.legal_entity_name,
    pan_ciphertext = EXCLUDED.pan_ciphertext,
    pan_hash = EXCLUDED.pan_hash,
    pan_last4 = EXCLUDED.pan_last4,
    gstin = EXCLUDED.gstin,
    onboarding_status = 'SUBMITTED',
    updated_at = NOW()
  RETURNING id INTO v_store_id;

  -- 2. Insert statutory consent log with canonical schema columns
  INSERT INTO public.owner_consent_logs (
    owner_user_id, store_id, consent_version,
    d1_business_identity, d2_tax_compliance, d3_bank_verification,
    d4_escrow_terms, d5_platform_fee, d6_damage_policy,
    d7_grievance_redressal, d8_dpdp_privacy_notice_unbundled,
    ip_address_hash, user_agent_hash, consented_at
  ) VALUES (
    p_owner_id, v_store_id, 'v1.0-2026-10-22',
    true, true, true, true, true, true, true, true,
    p_consent_ip_hash, p_consent_ua_hash, NOW()
  );

  -- 3. Update owner account status
  UPDATE public.owner_accounts
  SET onboarding_status = 'SUBMITTED', legal_name = p_legal_name, updated_at = NOW()
  WHERE id = p_owner_id;

  -- 4. Update legacy kyc application for backwards compatibility
  INSERT INTO public.owner_kyc_applications (user_id, status, submitted_at, updated_at)
  VALUES (p_owner_id, 'submitted', NOW(), NOW())
  ON CONFLICT (user_id) DO UPDATE SET
    status = 'submitted', updated_at = NOW();

  RETURN jsonb_build_object('success', true, 'store_id', v_store_id);
EXCEPTION WHEN OTHERS THEN
  -- Transaction automatically rolls back on any exception
  RAISE EXCEPTION 'Onboarding submission failed: %', SQLERRM;
END;
$$;
```

---

### Finding BE-HIGH-02: Dual Divergent Onboarding Architectures & Split-Brain State

- **Severity**: **HIGH** (CVSS: 7.9 — `CVSS:3.1/AV:N/AC:L/PR:L/UI:R/S:U/C:L/I:H/A:H`)
- **Priority**: **P1**
- **CWE**: CWE-436 (Interpretation Conflict), CWE-840 (Business Logic Errors)
- **Cross-Reference**: `08-findings-register.csv` (F-11, F-12), `04-backend-api-review.md` (§ 1.1.5, § 4.5)
- **Affected Files**:
  - Pipeline A: [`src/app/api/owner/onboarding/*`](file:///c:/Users/sunil/Downloads/gorentls/gorentals-frontend/src/app/api/owner/onboarding/submit/route.ts)
  - Pipeline B: [`src/app/api/owner/kyc/*`](file:///c:/Users/sunil/Downloads/gorentls/gorentals-frontend/src/app/api/owner/kyc/submit/route.ts)
  - Admin Approval: [`src/app/actions/admin.ts`](file:///c:/Users/sunil/Downloads/gorentls/gorentals-frontend/src/app/actions/admin.ts) vs [`src/app/api/admin/compliance/[ownerId]/action/route.ts`](file:///c:/Users/sunil/Downloads/gorentls/gorentals-frontend/src/app/api/admin/compliance/[ownerId]/action/route.ts)

#### 1. Forensic Evidence & Architecture Divergence

The GoRentls backend contains two competing, unaligned onboarding pipelines running in parallel:

| Dimension | Modern Engine (`/api/owner/onboarding/*`) | Legacy Pipeline (`/api/owner/kyc/*`) |
| :--- | :--- | :--- |
| **Profile Table** | `public.store_onboarding_profiles` | `public.owner_kyc_applications` |
| **Account Table** | `public.owner_accounts` | `public.users` (`kyc_status`) |
| **Tax Table** | `public.owner_tax_profiles` (plural) | `public.owner_tax_profile` (singular) |
| **Bank Table** | `public.owner_bank_accounts` | `public.payout_methods` / `owner_payout_accounts` |
| **Draft Table** | `public.store_onboarding_drafts` | `public.owner_kyc_drafts` |
| **Consents** | `public.owner_consent_logs` | `public.kyc_declarations` |
| **Status Enum** | `SUBMITTED`, `APPROVED`, `REJECTED` | `submitted`, `approved`, `rejected` |
| **Admin Route** | `/api/admin/compliance/[ownerId]/action` | `approveKycApplicationAction` in `admin.ts` |

#### 2. Forensic Impact & Failure Modes

1. **State Desynchronization**: If an owner completes onboarding via the modern wizard, their data is written to `store_onboarding_profiles` and `owner_tax_profiles`. If an administrator reviews the submission using the legacy admin dashboard (`src/app/actions/admin.ts`), the admin updates `owner_kyc_applications.status = 'approved'`.
2. However, the listing activation gate (`src/lib/compliance/gates.ts`) checks `owner_tax_profiles` and `owner_compliance_decisions`. Since the legacy admin action does not insert a record into `owner_compliance_decisions`, the owner remains permanently blocked from publishing listings!
3. Conversely, if an owner onboards via `/api/owner/kyc/submit`, they never populate `store_onboarding_profiles`. When navigating to the store settings dashboard, the UI detects missing store data and redirects them back to the onboarding wizard.

#### 3. Drop-In Production Remediation

1. **Deprecate Pipeline B (`/api/owner/kyc/*`)**: Convert `/api/owner/kyc/*` route handlers into HTTP 308 Permanent Redirects or thin compatibility adapters delegating to `/api/owner/onboarding/*`.
2. **Synchronize Admin Approval Actions**: Ensure that approving an owner updates BOTH `owner_kyc_applications` AND `owner_compliance_decisions` in a single transaction.

```typescript
// REMEDIATION: src/app/actions/admin.ts
// In approveKycApplicationAction, execute unified status propagation:
export async function approveKycApplicationAction(ownerId: string, remarks?: string) {
  const adminClient = getSupabaseAdminClient();
  const now = new Date().toISOString();

  // 1. Update legacy kyc application
  await adminClient
    .from('owner_kyc_applications')
    .update({ status: 'approved', reviewed_at: now, rejection_reason: null })
    .eq('user_id', ownerId);

  // 2. Update store onboarding profile
  await adminClient
    .from('store_onboarding_profiles')
    .update({ onboarding_status: 'APPROVED', updated_at: now })
    .eq('owner_user_id', ownerId);

  // 3. Populate modern compliance decision so listing activation gate passes:
  await adminClient
    .from('owner_compliance_decisions')
    .upsert({
      owner_id: ownerId,
      status: 'APPROVED',
      decided_by: 'ADMIN',
      reasons: remarks ? [remarks] : ['Administrative manual review approval'],
      evaluated_at: now,
      valid_until: new Date(Date.now() + 365 * 24 * 60 * 60 * 1000).toISOString(),
    }, { onConflict: 'owner_id' });

  // 4. Update owner_accounts
  await adminClient
    .from('owner_accounts')
    .update({ onboarding_status: 'APPROVED', updated_at: now })
    .eq('id', ownerId);
}
```

---

### Finding BE-HIGH-03: Master Compliance Feature Flag Defaults to Fail-Open

- **Severity**: **HIGH** (CVSS: 7.7 — `CVSS:3.1/AV:N/AC:L/PR:N/UI:N/S:U/C:N/I:H/A:N`)
- **Priority**: **P1**
- **CWE**: CWE-1188 (Insecure Default Initialization of Resource)
- **Cross-Reference**: `08-findings-register.csv` (F-04, F-13), `04-backend-api-review.md` (§ 1.1.6, § 4.6)
- **Affected Files**:
  - [`src/lib/compliance/featureFlags.ts`](file:///c:/Users/sunil/Downloads/gorentls/gorentals-frontend/src/lib/compliance/featureFlags.ts) (Lines 35–40)
  - [`src/lib/compliance/gates.ts`](file:///c:/Users/sunil/Downloads/gorentls/gorentals-frontend/src/lib/compliance/gates.ts) (Lines 64, 315)

#### 1. Verbatim Code Evidence

From [`src/lib/compliance/featureFlags.ts`](file:///c:/Users/sunil/Downloads/gorentls/gorentals-frontend/src/lib/compliance/featureFlags.ts):
```typescript
// Lines 35-40:
    OWNER_COMPLIANCE_ONBOARDING: parseBool(
      process.env.OWNER_COMPLIANCE_ONBOARDING ??
        process.env.FEATURE_OWNER_COMPLIANCE_ONBOARDING ??
        process.env.NEXT_PUBLIC_FEATURE_OWNER_COMPLIANCE_ONBOARDING,
      false // <-- VERBATIM VULNERABILITY: Defaults to FALSE in production!
    ),
```

From [`src/lib/compliance/gates.ts`](file:///c:/Users/sunil/Downloads/gorentls/gorentals-frontend/src/lib/compliance/gates.ts):
```typescript
// Lines 63-66 in evaluateListingActivationGate:
  // 1. Honor master feature flag
  if (!isOwnerComplianceOnboardingEnabled()) {
    return { allowed: true }; // <-- Fails OPEN!
  }

// Lines 314-317 in evaluateCheckoutGate:
  // 1. Honor master feature flag
  if (!isOwnerComplianceOnboardingEnabled()) {
    return { allowed: true }; // <-- Fails OPEN!
  }
```

#### 2. Forensic Analysis & Exploit Scenario

1. If the environment variable `OWNER_COMPLIANCE_ONBOARDING` is omitted or unset, `isOwnerComplianceOnboardingEnabled()` resolves to `false`.
2. When evaluated in `evaluateListingActivationGate` and `evaluateCheckoutGate`, the gate immediately returns `{ allowed: true }` without performing ANY identity, GSTIN, PAN, or bank account verification checks.
3. In a freshly deployed staging, preview, or production environment without explicit feature flag overrides, any user can publish listings and collect checkout payments without undergoing KYC or GST compliance.

#### 3. Drop-In Production Remediation

Invert the default to `true` (fail-closed in production) and require an explicit opt-out only in development or test environments:

```typescript
// REMEDIATION: src/lib/compliance/featureFlags.ts
  const isProduction = process.env.NODE_ENV === 'production';

  return {
    // In production, compliance onboarding MUST be enabled by default (fail-closed)
    OWNER_COMPLIANCE_ONBOARDING: parseBool(
      process.env.OWNER_COMPLIANCE_ONBOARDING ??
        process.env.FEATURE_OWNER_COMPLIANCE_ONBOARDING ??
        process.env.NEXT_PUBLIC_FEATURE_OWNER_COMPLIANCE_ONBOARDING,
      isProduction ? true : false
    ),
```

---

### Finding BE-HIGH-04: Client-Side Direct Listing Creation Bypasses Activation Gate

- **Severity**: **HIGH** (CVSS: 7.5 — `CVSS:3.1/AV:N/AC:L/PR:L/UI:N/S:U/C:N/I:H/A:N`)
- **Priority**: **P1**
- **CWE**: CWE-602 (Client-Side Enforcement of Server-Side Security)
- **Cross-Reference**: `08-findings-register.csv` (F-04), `04-backend-api-review.md` (§ 1.1.7, § 4.7)
- **Affected Files**:
  - [`src/services/listings.ts`](file:///c:/Users/sunil/Downloads/gorentls/gorentals-frontend/src/services/listings.ts) (Lines 479–545)
  - [`supabase/migrations/20261020000000_database_hardening_and_perf_optimization.sql`](file:///c:/Users/sunil/Downloads/gorentls/supabase/migrations/20261020000000_database_hardening_and_perf_optimization.sql) (Line 138)

#### 1. Verbatim Code Evidence

From [`src/services/listings.ts`](file:///c:/Users/sunil/Downloads/gorentls/gorentals-frontend/src/services/listings.ts):
```typescript
// Lines 479-483, 527-540:
export async function createListing(
  listing: Omit<Listing, 'id' | 'created_at' | 'average_rating' | 'total_reviews' | 'total_views'>
): Promise<Listing> {
  const { data: { user } } = await supabase.auth.getUser();
  if (!user) throw new Error('Not authenticated');

  // ... constructs payload ...

  const { data, error } = await supabase
    .from('listings')
    .insert(payload)
    .select(...)
    .single();

  if (error) throw error;
  return mapListingResponse(data);
}
```

From migration `20261020000000_database_hardening_and_perf_optimization.sql`:
```sql
-- Line 138:
CREATE POLICY "listings_insert_owner" ON public.listings
  FOR INSERT TO authenticated
  WITH CHECK (auth.uid() = owner_id);
```

#### 2. Forensic Analysis & Exploit Scenario

1. The frontend client service `createListing` directly inserts new listing rows into `public.listings` using the browser's Supabase SDK.
2. It completely bypasses the backend API route `/api/owner/listings/manage` and does NOT evaluate `evaluateListingActivationGate(ownerId, stateCode)`.
3. The database RLS policy on `public.listings` for `INSERT` only verifies `auth.uid() = owner_id`. It does NOT verify whether the owner has passed KYC or has an approved compliance profile.
4. An authenticated renter or unverified owner can execute `supabase.from('listings').insert({ owner_id: user.id, is_published: true, ... })` directly from their browser console to publish active listings without verification.

#### 3. Drop-In Production Remediation

1. **Harden the PostgreSQL RLS Policy** on `public.listings`: Enforce that `is_published` can only be set to `true` if the owner possesses an `APPROVED` compliance decision in `owner_compliance_decisions` or `owner_kyc_applications`.
2. Alternatively, route all listing mutations through a secure Server Action or API route that enforces `evaluateListingActivationGate`:

```sql
-- REMEDIATION: PostgreSQL Migration to harden listings insert policy
DROP POLICY IF EXISTS "listings_insert_owner" ON public.listings;

CREATE POLICY "listings_insert_owner_verified" ON public.listings
  FOR INSERT TO authenticated
  WITH CHECK (
    auth.uid() = owner_id
    AND (
      -- Draft listings are permitted for unverified owners:
      is_published = false
      OR
      -- Published listings strictly require an approved KYC state:
      EXISTS (
        SELECT 1 FROM public.owner_compliance_decisions
        WHERE owner_id = auth.uid() AND status = 'APPROVED'
      )
      OR
      EXISTS (
        SELECT 1 FROM public.owner_kyc_applications
        WHERE user_id = auth.uid() AND status = 'approved'
      )
    )
  );
```

---

### Finding BE-MED-01: Service-Role Elevation as RLS Fallback Anti-Pattern

- **Severity**: **MEDIUM** (CVSS: 6.5 — `CVSS:3.1/AV:N/AC:L/PR:L/UI:N/S:U/C:H/I:L/A:N`)
- **Priority**: **P2**
- **CWE**: CWE-250 (Execution with Unnecessary Privileges)
- **Cross-Reference**: `04-backend-api-review.md` (§ 1.1.7, § 4.7)
- **Affected Files**:
  - [`src/app/actions/settings.ts`](file:///c:/Users/sunil/Downloads/gorentls/gorentals-frontend/src/app/actions/settings.ts) (Lines 40–55)
  - [`src/app/actions/availability.ts`](file:///c:/Users/sunil/Downloads/gorentls/gorentals-frontend/src/app/actions/availability.ts) (Lines 89, 515)
  - [`src/lib/auth.ts`](file:///c:/Users/sunil/Downloads/gorentls/gorentals-frontend/src/lib/auth.ts) (Line 42)

#### 1. Verbatim Code Evidence

From [`src/app/actions/settings.ts`](file:///c:/Users/sunil/Downloads/gorentls/gorentals-frontend/src/app/actions/settings.ts):
```typescript
// Lines 39-44:
    // Fallback: If user-scoped client encountered RLS issues, use server service role key
    if (error && process.env.SUPABASE_SERVICE_ROLE_KEY && process.env.NEXT_PUBLIC_SUPABASE_URL) {
      console.warn('[updateAutoApproveAction] User-scoped upsert failed, falling back to admin client:', error.message || error);
      try {
        const adminClient = getSupabaseAdminClient();
        const adminRes = await adminClient
          .from('user_settings')
...
```

From [`src/app/actions/availability.ts`](file:///c:/Users/sunil/Downloads/gorentls/gorentals-frontend/src/app/actions/availability.ts):
```typescript
// Lines 89-94:
    // If user client fails due to RLS, fallback to admin client
    if (error && isRlsViolation(error)) {
      const adminClient = getSupabaseAdminClient();
      return await adminClient.from('listing_availability')...
```

#### 2. Forensic Analysis & Exploit Scenario

1. In multiple Server Actions, when a query executed with the caller's JWT fails (often due to an RLS policy restriction or missing policy), the catch block silently instantiates `getSupabaseAdminClient()` and re-executes the operation with service-role permissions.
2. This constitutes an architectural anti-pattern: Row-Level Security exists specifically to prevent unauthorized access. If an RLS policy fails, it indicates an authorization defect or policy misconfiguration.
3. Silently bypassing RLS with the service-role client undermines the database defense-in-depth model and masks tenancy bugs.

#### 3. Drop-In Production Remediation

1. Remove the service-role fallback catch blocks from `src/app/actions/settings.ts` and `src/app/actions/availability.ts`.
2. Fix the underlying PostgreSQL RLS policies so that authenticated users possess explicit `SELECT` and `UPSERT` privileges on their own rows.

```sql
-- Fix RLS policy on user_settings:
CREATE POLICY "user_settings_self_manage" ON public.user_settings
  FOR ALL TO authenticated
  USING (auth.uid() = user_id)
  WITH CHECK (auth.uid() = user_id);
```

```typescript
// REMEDIATION: src/app/actions/settings.ts
// Remove fallback admin elevation; return clean error if user-scoped client fails:
    if (error) {
      console.error('[updateAutoApproveAction] Upsert failed:', error.message);
      return { success: false, error: 'Failed to update auto-approve setting' };
    }
    return { success: true };
```

---

### Finding BE-MED-02: GST Verification Provider Missing HTTP Timeout & Storing Raw External Payload

- **Severity**: **MEDIUM** (CVSS: 6.2 — `CVSS:3.1/AV:N/AC:L/PR:L/UI:N/S:U/C:L/I:N/A:L`)
- **Priority**: **P2**
- **CWE**: CWE-400 (Uncontrolled Resource Consumption), CWE-359 (Exposure of Private Personal Information)
- **Legal Mandate**: DPDP Act 2023 Section 6 (Data Minimization)
- **Cross-Reference**: `04-backend-api-review.md` (§ 1.1.9, § 4.9)
- **Affected Files**:
  - [`src/lib/compliance/providers/gst.ts`](file:///c:/Users/sunil/Downloads/gorentls/gorentals-frontend/src/lib/compliance/providers/gst.ts) (Lines 126, 161)

#### 1. Verbatim Code Evidence

From [`src/lib/compliance/providers/gst.ts`](file:///c:/Users/sunil/Downloads/gorentls/gorentals-frontend/src/lib/compliance/providers/gst.ts):
```typescript
// Lines 126-133:
    try {
      const response = await fetch(this.apiUrl, {
        method: 'POST',
        headers: {
          'Content-Type': 'application/json',
          'Authorization': `Bearer ${this.apiKey}`,
        },
        body: JSON.stringify({ id_number: gstin }),
      }); // <-- Missing AbortSignal timeout!

// Line 161:
      return {
        provider: 'EXTERNAL_GST',
        referenceId: data?.client_id || referenceId,
        status: 'SUCCESS',
        verificationStatus: isGstActive ? 'VERIFIED' : 'MANUAL_REVIEW',
        legalBusinessName: data?.data?.lgnm || tradeName,
        tradeName: data?.data?.tradeNam || tradeName,
        stateCode: validation.stateCode,
        taxRegime: data?.data?.dty === 'Composite' ? 'COMPOSITION' : 'REGULAR',
        isActive: isGstActive,
        rawResponse: data, // <-- Stores unredacted third-party PII snapshot!
      };
```

#### 2. Forensic Analysis & Exploit Scenario

1. The `fetch(this.apiUrl, ...)` call lacks an `AbortSignal.timeout(...)`. When third-party GST sandbox or production endpoints experience network latency or downstream portal degradation, worker threads hang indefinitely, leading to socket exhaustion.
2. In line 161, `rawResponse: data` is persisted into `owner_verification_results.provider_snapshot`. External GST APIs (ClearTax, Karza, Surepass) return extensive metadata, including promoter PANs, residential addresses, mobile numbers, and detailed monthly filing histories. Storing this unredacted raw payload breaches DPDP Act 2023 Section 6 data minimization mandates.

#### 3. Drop-In Production Remediation

```typescript
// REMEDIATION: src/lib/compliance/providers/gst.ts
// Add 10s timeout and sanitize rawResponse:
      const response = await fetch(this.apiUrl, {
        method: 'POST',
        headers: {
          'Content-Type': 'application/json',
          'Authorization': `Bearer ${this.apiKey}`,
        },
        body: JSON.stringify({ id_number: gstin }),
        signal: AbortSignal.timeout(10000), // Enforce 10s timeout
      });

// Redact raw payload before returning:
      const sanitizedSnapshot = {
        gstin: validation.gstin,
        status: data?.data?.sts || data?.data?.status,
        tradeName: data?.data?.tradeNam,
        legalName: data?.data?.lgnm,
        stateCode: validation.stateCode,
        verifiedAt: new Date().toISOString(),
      };

      return {
        provider: 'EXTERNAL_GST',
        referenceId: data?.client_id || referenceId,
        status: 'SUCCESS',
        verificationStatus: isGstActive ? 'VERIFIED' : 'MANUAL_REVIEW',
        legalBusinessName: data?.data?.lgnm || tradeName,
        tradeName: data?.data?.tradeNam || tradeName,
        stateCode: validation.stateCode,
        taxRegime: data?.data?.dty === 'Composite' ? 'COMPOSITION' : 'REGULAR',
        isActive: isGstActive,
        rawResponse: sanitizedSnapshot,
      };
```

---

### Finding BE-MED-03: GST Turnover Calculation Currency Mismatch & User-Level Scope

- **Severity**: **MEDIUM** (CVSS: 5.8 — `CVSS:3.1/AV:N/AC:L/PR:L/UI:N/S:U/C:N/I:L/A:L`)
- **Priority**: **P2**
- **CWE**: CWE-682 (Incorrect Calculation)
- **Legal Mandate**: CGST Act 2017 Section 22(1) (Aggregate Turnover Threshold across All PAN Entities)
- **Cross-Reference**: `04-backend-api-review.md` (§ 1.1.10)
- **Affected Files**:
  - [`src/app/api/owner/kyc/turnover/route.ts`](file:///c:/Users/sunil/Downloads/gorentls/gorentals-frontend/src/app/api/owner/kyc/turnover/route.ts) (Lines 45–65)

#### 1. Verbatim Code Evidence

From [`src/app/api/owner/kyc/turnover/route.ts`](file:///c:/Users/sunil/Downloads/gorentls/gorentals-frontend/src/app/api/owner/kyc/turnover/route.ts):
```typescript
// Lines 46-52:
    const { data: payouts, error: payoutError } = await admin
      .from('payouts')
      .select('gross_amount, net_amount, status, created_at')
      .eq('owner_id', user.id)
      .in('status', ['COMPLETED', 'PROCESSED', 'PAID', 'PENDING', 'PROCESSING'])
      .gte('created_at', fyStartDate.toISOString())
      .lte('created_at', fyEndDate.toISOString());

// Line 58-60:
    const totalTurnover = (payouts || []).reduce((acc, p) => acc + Number((p as any).gross_amount || (p as any).net_amount || 0), 0);
    const threshold = Number(process.env.GST_THRESHOLD_INR || 2000000); // Default Rs 20 Lakh
    const warningThreshold = threshold * 0.8; // 80% (Rs 16 Lakh)
```

#### 2. Forensic Analysis & Exploit Scenario

1. **Denomination Ambiguity**: The `payouts` table in GoRentls records amounts in Paisa integers (e.g. `200000` paise = Rs 2,000). If `payouts.gross_amount` is summed directly against `threshold = 2000000` (which is in Rupees, Rs 20 Lakhs), an owner who has only earned Rs 20,000 (2,000,000 paise) will falsely breach the threshold and trigger emergency lockouts!
2. **PAN-Level Scope Violation**: CGST Act Section 22 defines aggregate turnover as the total value of supplies made by a taxable person across India under the SAME Permanent Account Number (PAN). Querying solely `eq('owner_id', user.id)` fails to aggregate turnover for owners who operate multiple stores or multi-user corporate accounts under a unified business PAN.

#### 3. Drop-In Production Remediation

1. Standardize amount units explicitly: divide paisa by 100 if stored in paise.
2. Group turnover by the owner's encrypted `pan_hash` across all associated owner accounts:

```typescript
// REMEDIATION: src/app/api/owner/kyc/turnover/route.ts
// 1. Identify PAN hash associated with current owner
    const { data: taxProfile } = await admin
      .from('owner_tax_profiles')
      .select('pan_hash, gst_status')
      .eq('owner_id', user.id)
      .maybeSingle();

// 2. Find all owner IDs sharing the same PAN hash (pan-wide aggregation)
    let relatedOwnerIds = [user.id];
    if (taxProfile?.pan_hash) {
      const { data: relatedProfiles } = await admin
        .from('owner_tax_profiles')
        .select('owner_id')
        .eq('pan_hash', taxProfile.pan_hash);
      if (relatedProfiles && relatedProfiles.length > 0) {
        relatedOwnerIds = relatedProfiles.map((p) => p.owner_id);
      }
    }

// 3. Query payouts across all related owner accounts
    const { data: payouts } = await admin
      .from('payouts')
      .select('gross_amount, net_amount, currency')
      .in('owner_id', relatedOwnerIds)
      .in('status', ['COMPLETED', 'PROCESSED', 'PAID'])
      .gte('created_at', fyStartDate.toISOString())
      .lte('created_at', fyEndDate.toISOString());

// 4. Sum with explicit Paisa to Rupee conversion
    const totalTurnoverRupees = (payouts || []).reduce((acc, p) => {
      const grossPaise = Number((p as any).gross_amount || 0);
      return acc + (grossPaise / 100);
    }, 0);
```

---

### Finding BE-MED-04: Unauthenticated Password Recovery Rate-Limit Absence & Mail-Bombing

- **Severity**: **MEDIUM** (CVSS: 5.3 — `CVSS:3.1/AV:N/AC:L/PR:N/UI:N/S:U/C:N/I:N/A:L`)
- **Priority**: **P2**
- **CWE**: CWE-799 (Improper Control of Generation of Code or Token)
- **Cross-Reference**: `04-backend-api-review.md` (§ 1.1.11)
- **Affected Files**:
  - [`src/app/actions/recovery.ts`](file:///c:/Users/sunil/Downloads/gorentls/gorentals-frontend/src/app/actions/recovery.ts) (Lines 11–75)

#### 1. Verbatim Code Evidence

From [`src/app/actions/recovery.ts`](file:///c:/Users/sunil/Downloads/gorentls/gorentals-frontend/src/app/actions/recovery.ts):
```typescript
// Lines 11-20:
export async function generateRecoveryLinkAction(email: string, type: 'reset' | 'login') {
  if (!email || !email.trim()) {
    throw new Error('Email is required');
  }

  const cleanEmail = email.trim().toLowerCase();

  try {
    const supabase = getSupabaseAdminClient();
    // ... generates link and calls sendEmail(cleanEmail, ...)
```

#### 2. Forensic Analysis & Exploit Scenario

1. Next.js Server Actions are public RPC endpoints accessible via HTTP POST.
2. `generateRecoveryLinkAction` takes an email parameter and immediately generates a Supabase admin recovery link and calls the transactional email provider (Resend).
3. It has zero IP rate limiting, zero token bucket, and no CAPTCHA challenge. An automated bot can invoke this action thousands of times per minute with arbitrary victim email addresses, causing denial of service, email bombing, and rapid exhaustion of the platform's Resend email quota.

#### 3. Drop-In Production Remediation

Implement sliding-window IP and email rate limiting (using Upstash Redis or Supabase RPC):

```typescript
// REMEDIATION: src/app/actions/recovery.ts
import { headers } from 'next/headers';
import { checkRateLimit } from '@/lib/rateLimiter';

export async function generateRecoveryLinkAction(email: string, type: 'reset' | 'login') {
  if (!email || !email.trim()) {
    throw new Error('Email is required');
  }

  const headersList = await headers();
  const clientIp = headersList.get('x-forwarded-for')?.split(',')[0].trim() || 'anonymous';
  const cleanEmail = email.trim().toLowerCase();

  // Enforce 3 recovery requests per hour per email, and 10 per hour per IP:
  const isAllowed = await checkRateLimit(`recovery:${cleanEmail}`, 3, 3600);
  const isIpAllowed = await checkRateLimit(`recovery_ip:${clientIp}`, 10, 3600);

  if (!isAllowed || !isIpAllowed) {
    throw new Error('Too many recovery attempts. Please try again after 1 hour.');
  }

  // Proceed with safe generation...
```

---

### Finding BE-LOW-01: Missing Composite Indexes for High-Frequency Bookings Queries

- **Severity**: **LOW** (CVSS: 3.7 — `CVSS:3.1/AV:N/AC:H/PR:L/UI:N/S:U/C:N/I:N/A:L`)
- **Priority**: **P3**
- **CWE**: CWE-400 (Uncontrolled Resource Consumption)
- **Cross-Reference**: `08-findings-register.csv` (F-16), `04-backend-api-review.md` (§ 1.1.12)
- **Affected Files**:
  - [`src/app/api/owner/metrics/route.ts`](file:///c:/Users/sunil/Downloads/gorentls/gorentals-frontend/src/app/api/owner/metrics/route.ts) (Lines 60–70)
  - [`supabase/migrations/`](file:///c:/Users/sunil/Downloads/gorentls/supabase/migrations/)

#### 1. Verbatim Code Evidence

From [`src/app/api/owner/metrics/route.ts`](file:///c:/Users/sunil/Downloads/gorentls/gorentals-frontend/src/app/api/owner/metrics/route.ts):
```typescript
// Lines 61-70:
      const { data: pendingData } = await adminSupabase
        .from('bookings')
        .select(`...`)
        .in('listing_id', listingIds)
        .in('status', ['PENDING', 'PENDING_OWNER_REVIEW'])
        .order('created_at', { ascending: false });
```

#### 2. Forensic Analysis & Exploit Scenario

The `bookings` table stores all historical platform reservations. In the owner dashboard, the `metrics` route queries `bookings` with filters on `listing_id` IN `(...)`, `status` IN `(...)`, and `created_at DESC`. Currently, `bookings` only has single-column B-tree indexes on `listing_id` and `renter_id`. When the table grows beyond 100,000 rows, PostgREST will perform Bitmap Index Scans with costly Heap Fetches, causing P99 latency spikes on owner dashboard page loads.

#### 3. Drop-In Production Remediation

```sql
-- PostgreSQL Migration: Add high-efficiency composite indexes for bookings queries
CREATE INDEX CONCURRENTLY IF NOT EXISTS idx_bookings_listing_status_created 
  ON public.bookings(listing_id, status, created_at DESC);

CREATE INDEX CONCURRENTLY IF NOT EXISTS idx_bookings_listing_status_end_date 
  ON public.bookings(listing_id, status, end_date);
```

---

### Finding BE-LOW-02: Invoicing Background Job Crash from Querying Missing DB Column

- **Severity**: **LOW / OPERATIONAL BUG** (CVSS: 4.0 — `CVSS:3.1/AV:N/AC:L/PR:H/UI:N/S:U/C:N/I:N/A:L`)
- **Priority**: **P3**
- **CWE**: CWE-398 (Indicator of Poor Code Quality)
- **Cross-Reference**: `08-findings-register.csv` (F-08), `04-backend-api-review.md` (§ 1.1.13)
- **Affected Files**:
  - [`src/services/invoicing.ts`](file:///c:/Users/sunil/Downloads/gorentls/gorentals-frontend/src/services/invoicing.ts) (Line 17)
  - [`src/app/api/jobs/generate-invoices/route.ts`](file:///c:/Users/sunil/Downloads/gorentls/gorentals-frontend/src/app/api/jobs/generate-invoices/route.ts) (Lines 40–52)

#### 1. Verbatim Code Evidence

From [`src/services/invoicing.ts`](file:///c:/Users/sunil/Downloads/gorentls/gorentals-frontend/src/services/invoicing.ts):
```typescript
// Lines 11-18:
      listing:listings (
        title,
        owner:users (
          id,
          email,
          full_name,
          gstin // <-- ERROR: Column does not exist on public.users!
        )
      ),
```

#### 2. Forensic Analysis & Exploit Scenario

The invoice generation service queries `listing.owner:users(id, email, full_name, gstin)`. In PostgreSQL, `public.users` contains user identity attributes, while `gstin` is stored in `public.owner_tax_profiles` and `public.store_onboarding_profiles`. Every execution of the cron worker at `/api/jobs/generate-invoices` throws a fatal PostgREST schema error: `column users.gstin does not exist`, halting automated invoice generation for all completed bookings.

#### 3. Drop-In Production Remediation

```typescript
// REMEDIATION: src/services/invoicing.ts
// Fix PostgREST select string in generateAndStoreInvoice:
  const { data: booking, error: fetchErr } = await supabase
    .from('bookings')
    .select(`
      *,
      listing:listings (
        title,
        owner_id,
        owner:users (
          id,
          email,
          full_name
        )
      ),
      renter:users (
        id,
        email,
        full_name
      )
    `)
    .eq('id', bookingId)
    .maybeSingle();

  // Fetch GSTIN separately from owner_tax_profiles or store_onboarding_profiles:
  const ownerId = booking?.listing?.owner_id;
  const { data: taxData } = await supabase
    .from('owner_tax_profiles')
    .select('gstin')
    .eq('owner_id', ownerId)
    .maybeSingle();

  const ownerGstin = taxData?.gstin || 'UNREGISTERED';
```

---

### Finding BE-LOW-03: Missing Startup Validation for Field Encryption Secrets

- **Severity**: **LOW / OPERATIONAL DEFECT** (CVSS: 3.5 — `CVSS:3.1/AV:L/AC:H/PR:H/UI:N/S:U/C:N/I:N/A:L`)
- **Priority**: **P3**
- **CWE**: CWE-457 (Use of Uninitialized Variable)
- **Cross-Reference**: `08-findings-register.csv` (F-19), `04-backend-api-review.md` (§ 1.1.14)
- **Affected Files**:
  - [`src/lib/validateEnv.ts`](file:///c:/Users/sunil/Downloads/gorentls/gorentals-frontend/src/lib/validateEnv.ts) (Lines 74–80)
  - [`src/lib/compliance/crypto.ts`](file:///c:/Users/sunil/Downloads/gorentls/gorentals-frontend/src/lib/compliance/crypto.ts) (Lines 21–29)

#### 1. Verbatim Code Evidence

From [`src/lib/validateEnv.ts`](file:///c:/Users/sunil/Downloads/gorentls/gorentals-frontend/src/lib/validateEnv.ts):
```typescript
// Lines 74-80:
const ALL_PRODUCTION_VARS = [
  'NEXT_PUBLIC_SUPABASE_URL',
  'NEXT_PUBLIC_SUPABASE_ANON_KEY',
  'SUPABASE_SERVICE_ROLE_KEY',
  'SUPABASE_JWT_SECRET',
  'CRON_SECRET',
  // <-- Missing COMPLIANCE_ENCRYPTION_KEY / FIELD_ENCRYPTION_KEY!
] as const;
```

#### 2. Forensic Analysis & Exploit Scenario

The encryption subsystem (`src/lib/compliance/crypto.ts`) requires `COMPLIANCE_ENCRYPTION_KEY` or `FIELD_ENCRYPTION_KEY` to encrypt and decrypt sensitive PAN and bank records. However, `src/lib/validateEnv.ts` does not include this secret in `ALL_PRODUCTION_VARS`. If a new production environment is provisioned without setting this environment variable, startup environment validation passes without warning, but user onboarding and payout workflows crash at runtime with `[CRITICAL_SECURITY] FIELD_ENCRYPTION_KEY is unconfigured`.

#### 3. Drop-In Production Remediation

```typescript
// REMEDIATION: src/lib/validateEnv.ts
// Add FIELD_ENCRYPTION_KEY to production verification:
const ALL_PRODUCTION_VARS = [
  'NEXT_PUBLIC_SUPABASE_URL',
  'NEXT_PUBLIC_SUPABASE_ANON_KEY',
  'SUPABASE_SERVICE_ROLE_KEY',
  'SUPABASE_JWT_SECRET',
  'CRON_SECRET',
  'FIELD_ENCRYPTION_KEY',
] as const;
```

---

## 4. Prioritized Remediation Roadmap & Execution Matrix

```
[Phase 1: Sprint 0 (Days 1–3)]  Stop-the-Bleed Security Fixes
  ├── BE-CRIT-01: Remove x-user-id header fallbacks & enforce edge header stripping
  ├── BE-CRIT-02: Encrypt bank accounts in owner_payout_accounts with AES-256-GCM
  └── BE-CRIT-03: Replace mock auto-approval in bank.ts with real Razorpay FAV API

[Phase 2: Sprint 1 (Week 1)]    Transaction Atomicity & Schema Alignment
  ├── BE-HIGH-01: Deploy submit_owner_onboarding_tx PostgreSQL RPC function
  ├── BE-HIGH-02: Deprecate /api/owner/kyc/* & synchronize admin approval actions
  ├── BE-HIGH-03: Invert OWNER_COMPLIANCE_ONBOARDING default to fail-closed (true)
  └── BE-LOW-02:  Fix gstin column query in invoicing.ts

[Phase 3: Sprint 2 (Week 2)]    DAL Unification & Access Control Hardening
  ├── BE-HIGH-04: Enforce verified KYC status on listings table INSERT via RLS
  ├── BE-MED-01:  Remove service-role fallback catch blocks from Server Actions
  ├── BE-MED-02:  Add AbortSignal.timeout(10s) and redact rawResponse in gst.ts
  └── BE-MED-03:  Standardize turnover calculation to INR Rupee units across PAN

[Phase 4: Sprint 3 (Week 3)]    Production Hardening & Verification
  ├── BE-MED-04:  Deploy Upstash Redis sliding-window rate limit on recovery.ts
  ├── BE-LOW-01:  Add composite indexes idx_bookings_listing_status_created
  └── BE-LOW-03:  Add FIELD_ENCRYPTION_KEY to validateEnv.ts ALL_PRODUCTION_VARS
```

### 4.1 Resource & Effort Estimation

| Phase | Finding IDs Addressed | Engineering Days | Risk of Regression | Success Metric |
| :--- | :--- | :---: | :---: | :--- |
| **Phase 1** | `BE-CRIT-01`, `BE-CRIT-02`, `BE-CRIT-03` | 2.5 Days | Low | Zero header spoofing; zero plaintext bank accounts; 100% verified penny-drops. |
| **Phase 2** | `BE-HIGH-01`, `BE-HIGH-02`, `BE-HIGH-03`, `BE-LOW-02` | 3.5 Days | Medium | Atomic 9-table commits; single onboarding state; automated invoices work. |
| **Phase 3** | `BE-HIGH-04`, `BE-MED-01`, `BE-MED-02`, `BE-MED-03` | 3.0 Days | Medium | Client direct-insert blocked; zero RLS bypass; GST timeout resilient. |
| **Phase 4** | `BE-MED-04`, `BE-LOW-01`, `BE-LOW-03` | 2.0 Days | Very Low | Password recovery protected against mail-bombing; P99 queries < 50ms. |

---

## 5. Verification & Test Plan

To independently verify the resolution of all 14 findings, the following test suites must be executed:

```bash
# 1. Type-Check Entire Backend & Action Codebase:
npx tsc --noEmit

# 2. Run Security & Compliance Unit Tests:
npx vitest run __tests__/compliance/
npx vitest run __tests__/owner-renter-strict-isolation.test.ts

# 3. Verify Header Spoofing Rejection:
# Issue an unauthenticated request with x-user-id: should return HTTP 401 Unauthorized
curl -i -X GET http://localhost:3000/api/owner/onboarding/draft \
  -H "x-user-id: 00000000-0000-0000-0000-000000000001"

# Expected:
# HTTP/1.1 401 Unauthorized
# {"success":false,"error":"Unauthorized: Valid authenticated session token required"}

# 4. Verify Bank Account Encryption in Database:
# Query owner_payout_accounts to confirm account_number is masked (****1234)
# and account_number_ciphertext contains valid AES-256-GCM payload.
```

---

## 6. Sign-Off & Approvals

| Reviewer Role | Status | Date | Signature |
| :--- | :--- | :--- | :--- |
| **Staff Backend Engineer** | **Approved** | 2026-10-22 | *Staff Backend Engineer (R2)* |
| **Security & Privacy Lead** | **Pending Review** | — | — |
| **Head of Engineering** | **Pending Review** | — | — |
