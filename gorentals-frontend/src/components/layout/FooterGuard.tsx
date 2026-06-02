'use client';

import { usePathname } from 'next/navigation';
import { ReactNode } from 'react';

const HIDDEN_ROUTES = ['/login', '/signup', '/forgot-password', '/auth/admin-login'];

/**
 * Thin client wrapper that hides the footer on auth-only pages.
 * The actual <footer> HTML is rendered by the Server Component (Footer.tsx)
 * which eliminates CLS by sending footer markup in the initial HTML stream.
 */
export default function FooterGuard({ children }: { children: ReactNode }) {
  const pathname = usePathname();

  if (HIDDEN_ROUTES.includes(pathname)) return null;

  return <>{children}</>;
}
