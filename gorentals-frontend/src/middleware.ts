/**
 * Next.js Edge Middleware — GoRentals Route Guard
 *
 * This file activates the route protection logic defined in proxy.ts.
 * Next.js requires the middleware to live at src/middleware.ts to intercept
 * requests at the edge BEFORE any page renders. Without this file, proxy.ts
 * was completely ignored and all protected routes were publicly accessible.
 */
export { proxy as middleware, config } from './proxy';
