# GoRentls Deployment Rollback Plan

This document details the emergency rollback procedures in case of deployment failure.

---

## 1. Version Control Rollback

In case of a severe build or routing failure on production branches:

1. Identify the stable commit before deployment (e.g. from the `release-v1-backup` branch).
2. Reset local and remote tracking branches:
   ```bash
   git checkout main
   git reset --hard release-v1-backup
   # If changes were already pushed, force update branch (requires team approval)
   # git push origin main --force
   ```

---

## 2. Environment Variables Rollback

If payment gating fails closed or causes checkout loop errors:

1. Restore environment settings to production variables:
   * Remove `NEXT_PUBLIC_PAYMENTS_ENABLED=false` or set to `true` (if gateways are ready).
   * Toggle `NEXT_PUBLIC_SANDBOX_MODE` to `false`.
2. Redeploy the standalone Next.js server on Vercel to rebuild and load the corrected process configurations.

---

## 3. Database Migration Rollback

If SQL updates or schema views break compatibility with old dashboard states:

1. Restore database state from the backup dump:
   ```bash
   # Restore schema and data to original state
   # npx supabase db reset
   ```
2. Verify all RLS policy statements match baseline specifications.

---

## 4. DNS / Routing Rollback

If edge middleware redirects cause infinite loops:

1. Delete or rename `src/middleware.ts` temporarily to deactivate Edge checks.
2. Direct all client-side authentication requests to fallback layouts (`ProtectedLayout`) which perform route validation on page render.
3. Redeploy the frontend.
