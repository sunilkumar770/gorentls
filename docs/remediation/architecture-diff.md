# Architecture Diff: GoRentls Owner Flow Remediation

**Document ID:** GO-RENTLS-ARCH-DIFF-2026  
**Status:** Approved for Implementation  
**Baseline:** Current `main` Branch  
**Target:** Hardened Canonical Architecture  

---

## 1. Schema & Database Layer Diff

### 1.1 `public.store_onboarding_profiles`
```diff
 CREATE TABLE public.store_onboarding_profiles (
     id UUID PRIMARY KEY DEFAULT gen_random_uuid(),
     owner_user_id UUID NOT NULL REFERENCES public.users(id) ON DELETE CASCADE,
     store_display_name TEXT NOT NULL,
     store_slug TEXT UNIQUE NOT NULL,
     legal_entity_name TEXT NOT NULL,
     entity_type TEXT NOT NULL,
-    pan_number TEXT NOT NULL CHECK (pan_number ~ '^[A-Z]{5}[0-9]{4}[A-Z]{1}$'),
+    pan_ciphertext TEXT NOT NULL,
+    pan_hash TEXT NOT NULL,
+    pan_last4 CHAR(4) NOT NULL CHECK (pan_last4 ~ '^[0-9]{4}$' OR pan_last4 ~ '^[0-9]{3}[A-Z]$' OR pan_last4 ~ '^[0-9]{4}[A-Z]?$'),
+    admin_notes TEXT,
+    rejection_reason TEXT,
+    reviewed_at TIMESTAMPTZ,
+    reviewed_by UUID REFERENCES public.users(id),
     state_code TEXT NOT NULL,
     city TEXT NOT NULL,
     pincode TEXT NOT NULL,
     inventory_category TEXT NOT NULL,
     tax_status TEXT NOT NULL,
     gstin TEXT,
     operator_licence_number TEXT,
     operator_licence_expiry TIMESTAMPTZ,
     bank_account_holder_name TEXT NOT NULL,
     bank_account_number_masked TEXT NOT NULL,
     bank_ifsc_code TEXT NOT NULL,
     onboarding_status TEXT NOT NULL DEFAULT 'DRAFT',
     payment_status TEXT NOT NULL DEFAULT 'PAYMENT_DISABLED',
     created_at TIMESTAMPTZ NOT NULL DEFAULT NOW(),
     updated_at TIMESTAMPTZ NOT NULL DEFAULT NOW()
 );
```

### 1.2 `public.owner_payout_accounts`
```diff
 CREATE TABLE public.owner_payout_accounts (
     id UUID PRIMARY KEY DEFAULT gen_random_uuid(),
     owner_id UUID NOT NULL REFERENCES public.users(id) ON DELETE CASCADE,
-    account_number VARCHAR(50) NOT NULL,
+    bank_account_number_masked VARCHAR(20) NOT NULL,
     ifsc_code VARCHAR(20) NOT NULL,
     account_holder_name VARCHAR(255) NOT NULL,
     razorpayx_fund_account_id VARCHAR(100),
     razorpayx_contact_id VARCHAR(100),
     is_verified BOOLEAN NOT NULL DEFAULT FALSE,
     created_at TIMESTAMPTZ NOT NULL DEFAULT NOW(),
     updated_at TIMESTAMPTZ NOT NULL DEFAULT NOW(),
     CONSTRAINT uq_owner_payout_accounts_owner UNIQUE (owner_id)
 );
```

### 1.3 `public.listings` Publication Guard Trigger
```diff
+ CREATE OR REPLACE FUNCTION public.guard_listing_status_update()
+ RETURNS TRIGGER
+ LANGUAGE plpgsql
+ SECURITY DEFINER
+ SET search_path = public
+ AS $$
+ DECLARE
+   v_is_service_role BOOLEAN;
+   v_owner_kyc_eligible BOOLEAN;
+ BEGIN
+   -- Check if executing via service role or admin
+   v_is_service_role := (current_setting('request.jwt.claim.role', true) = 'service_role' OR auth.role() = 'service_role');
+   
+   IF NOT v_is_service_role THEN
+     -- Check if owner is attempting to self-publish
+     IF (NEW.is_published = true OR NEW.status = 'active') AND (OLD.is_published = false OR OLD.status <> 'active') THEN
+       SELECT COALESCE(onboarding_status = 'APPROVED', false) INTO v_owner_kyc_eligible
+       FROM public.store_onboarding_profiles
+       WHERE owner_user_id = NEW.owner_id
+       ORDER BY created_at DESC LIMIT 1;
+       
+       IF NOT COALESCE(v_owner_kyc_eligible, false) THEN
+         RAISE EXCEPTION 'UNAUTHORIZED_PUBLISH: Owner compliance verification required before publishing listings.'
+           USING ERRCODE = '42501';
+       END IF;
+     END IF;
+   END IF;
+   RETURN NEW;
+ END;
+ $$;
+
+ DROP TRIGGER IF EXISTS trg_guard_listing_status_update ON public.listings;
+ CREATE TRIGGER trg_guard_listing_status_update
+ BEFORE UPDATE OF is_published, status ON public.listings
+ FOR EACH ROW
+ EXECUTE FUNCTION public.guard_listing_status_update();
```

---

## 2. API & Service Layer Diff

### 2.1 Edge Middleware ([`src/middleware.ts`](file:///c:/Users/sunil/Downloads/gorentls/gorentals-frontend/src/middleware.ts))
```diff
- // Early return for API routes to let route handlers manage their own auth
- if (pathname.startsWith('/api/')) {
-   return response;
- }
+ // Sensitive API routes requiring strict edge session validation
+ const isProtectedApi = 
+   pathname.startsWith('/api/owner/') || 
+   pathname.startsWith('/api/admin/') ||
+   pathname.startsWith('/api/payments/');
+
+ if (isProtectedApi) {
+   const token = request.cookies.get('gorentals_token')?.value || request.cookies.get('token')?.value;
+   if (!token) {
+     return NextResponse.json({ error: 'Unauthorized: Missing session credentials' }, { status: 401 });
+   }
+   const payload = await verifyAndParseToken(token);
+   if (!payload || isTokenExpired(payload)) {
+     return NextResponse.json({ error: 'Unauthorized: Session expired or invalid signature' }, { status: 401 });
+   }
+ } else if (pathname.startsWith('/api/')) {
+   return response;
+ }
```

### 2.2 Onboarding Submission ([`src/app/api/owner/onboarding/submit/route.ts`](file:///c:/Users/sunil/Downloads/gorentls/gorentals-frontend/src/app/api/owner/onboarding/submit/route.ts))
```diff
- pan_number: body.panNumber.trim().toUpperCase(),
+ pan_ciphertext: encryptSensitiveField(body.panNumber.trim().toUpperCase()),
+ pan_hash: hashSensitiveField(body.panNumber.trim().toUpperCase()),
+ pan_last4: body.panNumber.trim().toUpperCase().slice(-4),

- // 3. Log Consents into owner_consent_logs (Swallowed catch block)
- try {
-   for (const [consentType, consented] of Object.entries(body.consents)) {
-     await adminClient.from('owner_consent_logs').insert({
-       consent_type: consentType,
-       consented: Boolean(consented),
-       ...
-     });
-   }
- } catch (cErr) {
-   console.warn('[ONBOARDING] Failed to write consent log:', cErr);
- }
+ // 3. Transactional Write to owner_consent_logs matching 8 boolean columns
+ const { error: consentErr } = await adminClient.from('owner_consent_logs').insert({
+   owner_user_id: context.ownerId,
+   store_id: storeId,
+   consent_version: body.consents.consentVersion,
+   d1_business_identity: body.consents.d1BusinessIdentity,
+   d2_gst_unregistered: body.consents.d2GstUnregistered,
+   d3_gst_registered: body.consents.d3GstRegistered,
+   d4_commercial_vehicle_compliance: body.consents.d4CommercialVehicleCompliance,
+   d5_payment_and_tds_authorisation: body.consents.d5PaymentAndTdsAuthorisation,
+   d6_marketplace_intermediary_role: body.consents.d6MarketplaceIntermediaryRole,
+   d7_refund_and_damage_rules: body.consents.d7RefundAndDamageRules,
+   d8_dpdp_privacy_notice_unbundled: body.consents.d8DpdpPrivacyNoticeUnbundled,
+   consent_sha256_hash: body.consents.consentSha256Hash,
+   ip_address: ip,
+   user_agent: userAgent,
+ });
+ if (consentErr) {
+   console.error('[ONBOARDING_FATAL] Statutory consent insert failed:', consentErr);
+   return NextResponse.json({ error: 'Failed to record statutory consent logs' }, { status: 500 });
+ }
```

### 2.3 Compliance Activation Gate ([`src/lib/compliance/gates.ts`](file:///c:/Users/sunil/Downloads/gorentls/gorentals-frontend/src/lib/compliance/gates.ts))
```diff
- if (!isComplianceOnboardingActive()) {
-   return { allowed: true };
- }
+ // Fail closed: Verify store onboarding approval
+ const admin = getSupabaseAdminClient();
+ const { data: storeProfile } = await admin
+   .from('store_onboarding_profiles')
+   .select('onboarding_status')
+   .eq('owner_user_id', ownerId)
+   .order('created_at', { ascending: false })
+   .limit(1)
+   .maybeSingle();
+
+ if (!storeProfile || storeProfile.onboarding_status !== 'APPROVED') {
+   return {
+     allowed: false,
+     reason: 'KYC_NOT_APPROVED',
+     message: 'Complete store verification and await administrative approval before publishing gear.',
+   };
+ }
```

### 2.4 Invoicing Service ([`src/services/invoicing.ts`](file:///c:/Users/sunil/Downloads/gorentls/gorentals-frontend/src/services/invoicing.ts))
```diff
- owner:users(full_name, email, phone, gstin)
+ owner:users(full_name, email, phone)
+ // Join user_profiles to fetch gst_number
```
