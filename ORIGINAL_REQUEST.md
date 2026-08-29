# Original User Request

## Initial Request — 2026-08-29T13:18:14Z

Review every file and every piece of code across the GoRentls frontend (Next.js + TypeScript + Supabase + Razorpay + Google Maps) and Java Spring Boot backend. Identify all remaining functional bugs, race conditions, edge-case failures, unhandled exceptions, and security vulnerabilities, implement clean fixes, and verify production readiness with automated tests and real builds.

Key Requirements:
1. R1. Full-Stack Code Review & Defect Identification (Auth, Bookings & Concurrency, Payments & Escrow, Maps & Geolocation, Admin & KYC, Notifications, RLS / Stored Procedures).
2. R2. Defect Remediation & Hardening (robust, minimal, idiomatic fixes, transactional integrity, atomic updates, graceful error handling).
3. R3. Automated Test Verification & Build Integrity (0 TypeScript errors `npx tsc --noEmit`, 0 Vitest test failures, 0 Maven test/build failures, 100% clean Next.js production build `npm run build`, zero unhandled rejections/exceptions).
4. Security & Privacy: No hardcoded secrets / leaked service role keys, proper CSP/CORS/Permissions-Policy, secure RLS policies.
5. Operating Rules: Follow AVO mode rules (check `.agent_memory.json` / avo summaries, test with terminal execution, log updates). Maintain `progress.md` and `plan.md` in your agent directory.
