// src/lib/safeRedirect.ts
export function getSafeRedirectPath(next: string | null): string {
  if (!next) return '/dashboard';
  // Must start with '/' but NOT with '//' (protocol-relative URL = external redirect)
  // Must not contain ':' before first '/' (catches http:// etc.)
  const isRelative = next.startsWith('/') && !next.startsWith('//') && !next.includes(':');
  return isRelative ? next : '/dashboard';
}
