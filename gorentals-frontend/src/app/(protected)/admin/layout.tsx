import React from 'react';
import type { Metadata } from 'next';
import { redirect } from 'next/navigation';
import { getCurrentUser } from '@/lib/auth';

export const metadata: Metadata = {
  robots: { index: false, follow: false },
};

export default async function AdminLayout({
  children,
}: {
  children: React.ReactNode;
}) {
  const user = await getCurrentUser();
  const role = (user?.role || '').replace(/^ROLE_/, '').toUpperCase();
  if (!user || (role !== 'ADMIN' && role !== 'SUPER_ADMIN')) {
    redirect('/admin/login');
  }

  return (
    <div className="flex min-h-screen flex-col bg-background">
      <div className="flex-1 w-full">
        {children}
      </div>
    </div>
  );
}
