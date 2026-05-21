import Link from 'next/link';
import { Home, Search, PlusSquare, Heart, User } from 'lucide-react';

export function BottomNav() {
  return (
    <div className="md:hidden fixed bottom-0 left-0 right-0 z-[50] flex items-center justify-around h-16 bg-surface-base border-t border-border-subtle">
      <Link href="/" className="flex flex-col items-center gap-1">
        <Home size={20} />
        <span className="text-[10px]">Home</span>
      </Link>
      <Link href="/search" className="flex flex-col items-center gap-1">
        <Search size={20} />
        <span className="text-[10px]">Search</span>
      </Link>
      <Link href="/create-listing" className="flex flex-col items-center gap-1">
        <PlusSquare size={20} />
        <span className="text-[10px]">List</span>
      </Link>
      <Link href="/dashboard/wishlist" className="flex flex-col items-center gap-1">
        <Heart size={20} />
        <span className="text-[10px]">Wishlist</span>
      </Link>
      <Link href="/dashboard" className="flex flex-col items-center gap-1">
        <User size={20} />
        <span className="text-[10px]">Profile</span>
      </Link>
    </div>
  );
}
