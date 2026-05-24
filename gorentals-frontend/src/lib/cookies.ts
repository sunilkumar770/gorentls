import Cookies from 'js-cookie';

const TOKEN_NAME = 'gorentals_token';

export function getToken(): string | null {
  return Cookies.get(TOKEN_NAME) || null;
}

export function setTokenCookie(token: string): void {
  Cookies.set(TOKEN_NAME, token, {
    expires: 7,
    sameSite: 'lax',
    secure: process.env.NEXT_PUBLIC_ENV === 'production',
    path: '/',
  });
}

export function deleteTokenCookie(): void {
  Cookies.remove(TOKEN_NAME, { path: '/' });
}
