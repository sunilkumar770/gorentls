import React from 'react';
import { RenterRouteGuard } from '@/components/auth/RenterRouteGuard';

export default function MyRentalsLayout({
  children,
}: {
  children: React.ReactNode;
}) {
  return <RenterRouteGuard>{children}</RenterRouteGuard>;
}
