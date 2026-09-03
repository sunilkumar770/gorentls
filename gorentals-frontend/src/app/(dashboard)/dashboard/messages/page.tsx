// src/app/(dashboard)/dashboard/messages/page.tsx
import { cookies } from 'next/headers'
import { getLightweightUser } from '@/lib/auth'

export const preferredRegion = 'bom1'; // Pin serverless execution to Mumbai (Asia-Pacific)
export const maxDuration = 15;        // Prevent long server execution hangs

import { redirect } from 'next/navigation'
import { getConversations } from '@/lib/messages'
import { ConversationList } from './components/ConversationList'
import { EmptyConversation } from './components/EmptyConversation'
import { parseToken, isTokenExpired } from '@/utils/jwt'

export default async function MessagesPage() {
  const cookieStore = await cookies()
  const token = cookieStore.get('gorentals_token')?.value || cookieStore.get('token')?.value

  if (!token) {
    redirect('/login?clear=true&redirect=/dashboard/messages')
  }

  const payload = parseToken(token)
  if (!payload || isTokenExpired(payload)) {
    redirect('/login?clear=true&redirect=/dashboard/messages')
  }

  const userId = payload.sub

  // Parallelize the user profile load and conversations query
  const [user, conversations] = await Promise.all([
    getLightweightUser(),
    getConversations(userId)
  ])

  if (!user) {
    redirect('/login?clear=true&redirect=/dashboard/messages')
  }

  return (
    <div className="h-[calc(100dvh-8rem)] flex overflow-hidden rounded-3xl border border-slate-200 dark:border-slate-800 bg-white dark:bg-slate-900 shadow-sm">
      {/* Left panel — conversation list */}
      <div className="w-full md:w-80 lg:w-96 border-r border-slate-200 dark:border-slate-800 flex flex-col shrink-0">
        <ConversationList conversations={conversations} currentUser={user} />
      </div>

      {/* Right panel — empty state on desktop */}
      <div className="hidden md:flex flex-1 items-center justify-center bg-slate-50 dark:bg-slate-950/20">
        <EmptyConversation />
      </div>
    </div>
  )
}
