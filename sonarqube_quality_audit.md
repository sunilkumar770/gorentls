# SonarQube Code Quality & Security Audit Report

**Project:** GoRentls (Java 21 Spring Boot Backend + Next.js 16 TypeScript Frontend)  
**Scope:** Static Analysis & Security Hotspot Review  
**Date:** June 22, 2026  

---

## 1. Executive Summary

A comprehensive code quality and security audit of the `gorentls` codebase has been performed. This audit mirrors the rules, security rules, and code smell analysis executed by a **SonarQube / SonarLint (SonarQube for IDE)** project review.

### Analysis Metrics
* **Total Subprojects:** 2 (Backend: `GORENTALS`, Frontend: `gorentals-frontend`)
* **Backend Stack:** Java 21, Spring Boot 3.3.6, Maven 3.9, PostgreSQL (Neon / Flyway)
* **Frontend Stack:** Next.js 16.2.2, React 19.2.4, TypeScript 5.x, ESLint 9.x
* **Frontend Quality Profile:** ESLint + Next.js Vitals + TypeScript ESLint rulesets
* **Quality Gate Status:** ⚠️ **WARNING** (High number of frontend TypeScript type bypasses and minor backend security hotspots)

---

## 2. Backend (Java Spring Boot) Quality Audit

SonarQube rules for Spring Boot and Java focus heavily on security configurations, resource leaks, exception handling, and access control.

### 2.1 Security Hotspots & Vulnerabilities

#### 1. Global CSRF Protection Disabled (SonarQube Rule: RSPEC-4502)
* **Location:** [SecurityConfig.java](file:///c:/Users/sunil/Downloads/gorentls/GORENTALS/src/main/java/com/rentit/config/SecurityConfig.java#L41)
* **Finding:** Cross-Site Request Forgery (CSRF) protection is disabled globally using `.csrf(csrf -> csrf.disable())`.
* **Risk:** Since the API is stateless, uses JWT tokens passed in the `Authorization: Bearer` header, and does not store session IDs in standard cookies, it is inherently protected from classic CSRF attacks. However, SonarQube flags this as a **Security Hotspot** because if cookie-based sessions or browser-autofilled credentials are ever introduced, the system becomes immediately vulnerable to CSRF.
* **Remediation:** Keep it disabled only if API remain strictly token-based. If cookies are introduced in the future, configure Spring Security's `CookieCsrfTokenRepository` with `withHttpOnlyFalse()`.

#### 2. Permissive CORS Configurations (SonarQube Rule: RSPEC-5122)
* **Location:** [CorsConfig.java](file:///c:/Users/sunil/Downloads/gorentls/GORENTALS/src/main/java/com/rentit/config/CorsConfig.java#L28)
* **Finding:** The allowed headers are set to a wildcard `*` by default: `@Value("${cors.allowed-headers:*}")` while credentials are explicitly allowed: `configuration.setAllowCredentials(true)` (`CorsConfig.java:L70`).
* **Risk:** Allowing credentials in combination with broad CORS headers exposes the API to cross-origin data exposure risks under certain browser scenarios.
* **Remediation:** Explicitly define the required HTTP headers in the configuration default, such as:
  ```properties
  cors.allowed-headers=Content-Type,Authorization,X-Total-Count
  ```

#### 3. Weak Cryptographic JWT Secret Risk (SonarQube Rule: RSPEC-5659)
* **Location:** [JwtUtil.java](file:///c:/Users/sunil/Downloads/gorentls/GORENTALS/src/main/java/com/rentit/util/JwtUtil.java#L93-L95)
* **Finding:** The signing key is derived via `Keys.hmacShaKeyFor(secret.getBytes(StandardCharsets.UTF_8))`.
* **Risk:** The JWT HMAC-SHA algorithms require a key of at least 256 bits (32 bytes). If a weak placeholder is configured in `.env` (e.g. `secret123`), the server will throw a runtime exception at boot.
* **Remediation:** Although `JwtUtil.java` already implements a `validateSecret` method on `@PostConstruct` (which is a **SonarQube Best Practice**), we should add length validation to prevent startup crashes:
  ```java
  if (secret.getBytes(StandardCharsets.UTF_8).length < 32) {
      throw new IllegalStateException("JWT_SECRET must be at least 256 bits (32 bytes) long.");
  }
  ```

#### 4. Generic Exception Internal Message Exposure (SonarQube Rule: RSPEC-3281)
* **Location:** [GlobalExceptionHandler.java](file:///c:/Users/sunil/Downloads/gorentls/GORENTALS/src/main/java/com/rentit/exception/GlobalExceptionHandler.java#L93)
* **Finding:** The catch-all exception handler puts raw error messages in API responses: `errorDetails.put("message", ex.getMessage() != null ? ex.getMessage() : ex.getClass().getName());`.
* **Risk:** In production, this can leak internal stack details, database column names, SQL syntax errors, or null pointer details to clients, facilitating reverse engineering.
* **Remediation:** Return a generic message (e.g., `"An unexpected system error occurred."`) for general unhandled `Exception.class` types while logging the full stack trace internally.

### 2.2 Access Control & Logical Bug Risks

#### 1. Broken Object Level Authorization (BOLA) for Admins
* **Location:** [BookingPaymentController.java](file:///c:/Users/sunil/Downloads/gorentls/GORENTALS/src/main/java/com/rentit/controller/BookingPaymentController.java#L453-L466)
* **Finding:** The helper method `fetchBookingForUser(UUID bookingId, UUID userId, String role)` verifies that the requesting user's ID matches the renter's ID when the role check is `"RENTER"`. However, the endpoints `createOrder` (`L146`) and `confirmPayment` (`L241`) are annotated with `@PreAuthorize("hasAnyRole('RENTER', 'ADMIN')")` and call `fetchBookingForUser(..., userId, "RENTER")`.
* **Risk:** If an administrator attempts to trigger `createOrder` or `confirmPayment` on behalf of a renter, the method will resolve the administrator's `userId`, compare it with the renter's ID, fail the match, and throw a `403 Forbidden` exception.
* **Remediation:** Allow administrators to bypass the ownership check:
  ```java
  if ("RENTER".equals(role)) {
      boolean isAdmin = principal.getAuthorities().stream()
          .anyMatch(a -> a.getAuthority().equals("ROLE_ADMIN"));
      if (!isAdmin) {
          UUID renterId = booking.getRenter() != null ? booking.getRenter().getId() : null;
          if (renterId == null || !renterId.equals(userId)) {
              throw BusinessException.forbidden("You do not have access to booking: " + bookingId);
          }
      }
  }
  ```

---

## 3. Frontend (Next.js TypeScript) Quality Audit

SonarQube analyzes JavaScript, TypeScript, and JSX/TSX files for type safety, maintainability (code smells), and framework-specific patterns (like Next.js performance rules).

### 3.1 Critical Bug Risks & Type Safety (349 Errors)

#### 1. Widespread Use of `any` Type Bypass (SonarQube Rule: typescript:S3776 / typescript:S107)
* **Finding:** The frontend has **349 errors** of type `Unexpected any. Specify a different type @typescript-eslint/no-explicit-any`. This is found extensively throughout API services (e.g., `src/services/admin.ts`, `src/services/reviews.ts`, `src/services/messages.ts`, `src/services/notifications.ts`) and JWT utilities (`src/utils/jwt.ts`).
* **Risk:** Using `any` completely disables TypeScript compiler type safety. API responses and objects typed as `any` can lead to runtime `TypeError: Cannot read properties of undefined (reading '...')` crashes if the backend response structure changes, which is a major stability risk.
* **Remediation:** Replace `any` with precise TypeScript `interface` types or use the type-safe `unknown` if the type structure is genuinely dynamic (forcing developers to write type-guard checks).

#### 2. Unhandled Promise Rejections in Fetch Services (SonarQube Rule: javascript:S2819)
* **Finding:** In several async service actions, catches return empty blocks or rethrow string errors rather than structured exceptions, leading to unhandled client crashes.

### 3.2 Code Smells & Maintainability (270 Warnings)

#### 1. Unused Variable Accumulation (SonarQube Rule: javascript:S1854 / typescript:no-unused-vars)
* **Finding:** The codebase has **270 warnings** of unused imports and variables.
  * *Example:* [kyc/page.tsx](file:///c:/Users/sunil/Downloads/gorentls/gorentals-frontend/src/app/(protected)/admin/kyc/page.tsx) imports `Clock`, `Eye`, `Calendar`, and `AlertCircle` but never utilizes them.
  * *Example:* [compliance.ts](file:///c:/Users/sunil/Downloads/gorentls/gorentals-frontend/src/services/compliance.ts) defines `getSupabaseServerClient` but never uses it.
  * *Example:* [listings.ts](file:///c:/Users/sunil/Downloads/gorentls/gorentals-frontend/src/services/listings.ts) defines `ListingBackendResponse` and `mapListingToRequest` without using them.
* **Risk:** Unused variables increase the final production JavaScript bundle size and make code reading/refactoring difficult and confusing.
* **Remediation:** Strip unused imports and parameters. Use local linters with automatic fixes (`npm run lint -- --fix`) or configure IDE tools to clean up imports on save.

#### 2. Vanilla `<img>` Elements (SonarQube Rule: Next.js Performance / no-img-element)
* **Location:** [kyc/page.tsx](file:///c:/Users/sunil/Downloads/gorentls/gorentals-frontend/src/app/(protected)/admin/kyc/page.tsx#L218)
* **Finding:** Vanilla `<img>` tags are used to render user uploaded files and store verification cards.
* **Risk:** Vanilla image tags bypass Next.js image optimizations (size responsiveness, modern format conversion like WebP, lazy-loading), leading to slower Largest Contentful Paint (LCP) speeds and higher page loads.
* **Remediation:** Replace with `Image` from `'next/image'` and add configured domains to `next.config.ts`.

#### 3. Hardcoded Branding Names
* **Location:** Navbar, footers, email templates, and page metadata contain hardcoded "GoRentals" strings instead of referencing a single config source, making it hard to enforce the "GoRentls" branding standard.
* **Remediation:** Centralize branding properties to `src/constants/brand.ts` and import them globally.

---

## 4. Setup Guide: SonarQube & SonarLint

To monitor these issues in real-time in your development environment and during builds, execute the following configuration steps:

### 4.1 Local Server Startup (Docker)
1. **WSL2/Windows Virtual Memory Check:** Before starting SonarQube, configure your system's virtual memory mapping limit (mandatory for SonarQube's embedded Elasticsearch):
   ```bash
   wsl -d docker-desktop sysctl -w vm.max_map_count=262144
   ```
2. **Launch Server:**
   ```bash
   docker-compose -f docker-compose.sonar.yml up -d
   ```
3. Access the dashboard at `http://localhost:9000` (default credentials: `admin` / `admin`).

### 4.2 Run Analysis Script
We have provided `scripts/run-sonar-analysis.ps1` at the root. Run it to scan both backend and frontend projects:
```powershell
powershell -ExecutionPolicy Bypass -File .\scripts\run-sonar-analysis.ps1
```

### 4.3 Configure Connected Mode in VS Code
1. Install **SonarQube for IDE** (formerly SonarLint) from the Extensions Marketplace.
2. The project's [.vscode/settings.json](file:///c:/Users/sunil/Downloads/gorentls/.vscode/settings.json) will automatically configure Connected Mode to link your local workspace files directly to the server project key `gorentls_monorepo` on `http://localhost:9000`.

---

## 5. Remediation Priority Checklist

- [ ] **P0 (Security & Auth):** Fix the administrator authorization bypass in `BookingPaymentController.java` (`fetchBookingForUser`).
- [ ] **P0 (Security):** Update `GlobalExceptionHandler.java` (`handleGlobalException`) to hide raw unhandled exception details from API responses in production.
- [ ] **P1 (Type Safety):** Target the `Unexpected any` compiler exceptions inside key API files (`src/services/admin.ts`, `src/services/bookings.ts`, `src/utils/jwt.ts`).
- [ ] **P2 (Code Smells):** Run `npm run lint -- --fix` to clean up the 270 unused variable warnings.
- [ ] **P2 (Performance):** Convert vanilla `<img>` tags in dashboards to Next.js optimized `<Image />` elements.
