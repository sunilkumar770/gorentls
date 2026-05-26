import Cookies from 'js-cookie';

const TOKEN_NAME = 'gorentals_token';

export function getToken(): string | null {
  return Cookies.get(TOKEN_NAME) || null;
}

export function setTokenCookie(token: string): void {
  const options: Cookies.CookieAttributes = {
    expires: 7,
    sameSite: 'lax',
    secure: process.env.NODE_ENV === 'production',
    path: '/',
  };

  // Dynamically set domain for sharing cookies between subdomains in production
  if (typeof window !== 'undefined') {
    const hostname = window.location.hostname;
    if (hostname.endsWith('gorentls.com')) {
      options.domain = '.gorentls.com';
    }
  }

  Cookies.set(TOKEN_NAME, token, options);
}

export function deleteTokenCookie(): void {
  const options: Cookies.CookieAttributes = { path: '/' };
  
  if (typeof window !== 'undefined') {
    const hostname = window.location.hostname;
    if (hostname.endsWith('gorentls.com')) {
      options.domain = '.gorentls.com';
    }
  }
  
  Cookies.remove(TOKEN_NAME, options);
}
