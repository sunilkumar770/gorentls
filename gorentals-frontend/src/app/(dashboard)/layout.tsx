import { getCurrentUserFull } from '@/lib/auth'
import { redirect } from 'next/navigation'
import { MobileTopBar } from '@/components/layout/MobileTopBar'
import { BottomNav } from '@/components/layout/BottomNav'
import { DashboardNav } from './components/DashboardNav'
import { loadRenterDashboardLayoutData, loadOwnerDashboardLayoutData } from './_data'

export default async function DashboardLayout({
  children,
}: {
  children: React.ReactNode
}) {
  const user = await getCurrentUserFull()

  if (!user) redirect('/login?redirect=/dashboard')

  const isOwnerOrAdmin = user.role === 'OWNER' || user.role === 'ADMIN'
  const data = isOwnerOrAdmin
    ? await loadOwnerDashboardLayoutData()
    : await loadRenterDashboardLayoutData()

  if (!data) redirect('/login?redirect=/dashboard')

  return (
    <div className="flex min-h-screen flex-col bg-background">
      {/* Desktop navigation */}
      <div className="hidden md:block">
        <DashboardNav 
          user={data.user} 
          unreadMessages={data.summary.unreadMessages}
          unreadNotifications={data.summary.unreadNotifications}
        />
      </div>
      {/* Mobile top bar */}
      <MobileTopBar />
      
      <main className="flex-1 pb-20 md:pb-0 max-w-7xl mx-auto w-full px-4 sm:px-6 lg:px-8 py-8 md:pt-8 pt-4">
        {children}
      </main>
      
      {/* Mobile bottom nav */}
      <BottomNav 
        unreadMessages={data.summary.unreadMessages}
        unreadNotifications={data.summary.unreadNotifications}
      />
    </div>
  )
}

