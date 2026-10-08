export const RATE_LIMIT_EXCLUDED = [
  '/api/auth/verify-turnstile',
  '/api/health',
  '/api/webhooks/razorpay'
];

export const SENSITIVE_ROUTES = [
  '/login',
  '/signup',
  '/api/auth',
  '/otp',
  '/checkout',
  '/api/payments',
  '/api/owner/onboarding'
];
