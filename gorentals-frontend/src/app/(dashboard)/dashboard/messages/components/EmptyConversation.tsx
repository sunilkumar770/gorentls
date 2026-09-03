import Link from 'next/link';
import { MessageSquare } from 'lucide-react';

export function EmptyConversation() {
  return (
    <div className="flex flex-col items-center justify-center text-center px-8 max-w-xs animate-in fade-in zoom-in duration-500">
      <div className="w-16 h-16 bg-surface-subtle rounded-2xl flex items-center justify-center mb-6">
        <MessageSquare className="w-8 h-8 text-text-muted" aria-hidden="true" />
      </div>
      <h3 className="text-lg font-bold text-text-primary mb-2 tracking-tight">
        Select a conversation
      </h3>
      <p className="text-sm text-text-muted leading-relaxed font-medium mb-6">
        Choose a conversation from the list, or start a new one from any listing page.
      </p>
      <Link
        href="/search"
        className="inline-flex items-center justify-center gap-2 px-6 py-2.5 rounded-full bg-brand-primary text-text-inverse text-sm font-semibold hover:bg-brand-hover transition-colors"
      >
        Browse Listings
      </Link>
    </div>
  )
}
