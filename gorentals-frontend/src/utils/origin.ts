export function getSafeOrigin(hostHeader: string | null): string {
  const siteUrl = process.env.NEXT_PUBLIC_SITE_URL || process.env.NEXT_PUBLIC_APP_URL;
  if (siteUrl) {
    try {
      return new URL(siteUrl).origin;
    } catch {}
  }

  if (!hostHeader) {
    return process.env.NODE_ENV === 'production' ? 'https://www.gorentls.com' : 'http://localhost:3000';
  }

  const hostname = hostHeader.split(':')[0].toLowerCase();
  const isDev = process.env.NODE_ENV !== 'production';

  if (isDev && (hostname === 'localhost' || hostname === '127.0.0.1')) {
    return `http://${hostHeader}`;
  }

  if (hostname === 'gorentls.com' || hostname === 'www.gorentls.com') {
    return 'https://www.gorentls.com';
  }

  // Trusted Vercel preview domains
  if (hostname.endsWith('.vercel.app') && /^[a-z0-9-]+(\.[a-z0-9-]+)*\.vercel\.app$/.test(hostname)) {
    return `https://${hostHeader}`;
  }

  return 'https://www.gorentls.com';
}
