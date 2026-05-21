/**
 * Next.js Edge Middleware — GoRentals Route Guard
 *
 * This file MUST exist at src/middleware.ts for Next.js to activate edge
 * route interception. proxy.ts is the implementation module; this file is
 * the required entrypoint that Next.js recognises.
 *
 * Without this file:
 *  - /admin, /owner, /dashboard are publicly accessible with no auth check
 *  - RBAC enforcement is completely bypassed
 *  - Token expiry checking does not run at the edge
 */
export { proxy as middleware, config } from './proxy';
