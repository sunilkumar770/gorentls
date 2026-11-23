export const RATE_LIMIT_EXCLUDED = [
  '/api/auth/verify-turnstile',
  '/api/health',
  '/api/webhooks/razorpay'
];

export const SENSITIVE_ROUTES = [
  '/login',
  '/signup',
  '/forgot-password',
  '/reset-password',
  '/api/auth',
  '/otp',
  '/checkout',
  '/api/payments',
  '/api/owner/onboarding',
  '/api/owner/onboarding/verify-gstin',
  '/api/owner/onboarding/verify-bank'
];
