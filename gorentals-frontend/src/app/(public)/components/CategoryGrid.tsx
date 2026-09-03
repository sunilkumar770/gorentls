'use client';

import React from 'react';
import { useRouter, useSearchParams } from 'next/navigation';
import { CATEGORIES } from '@/constants';
import { Car, Bike, Camera, PartyPopper } from 'lucide-react';

const CATEGORY_ICONS: Record<string, React.ComponentType<{ className?: string }>> = {
  car: Car,
  bike: Bike,
  camera: Camera,
  'party-popper': PartyPopper,
};

export function CategoryGrid() {
  const router = useRouter();
  const searchParams = useSearchParams();
  const activeCategory = searchParams.get('category') || '';

  const handleCategorySelection = (slug: string) => {
    const params = new URLSearchParams(searchParams.toString());
    if (activeCategory === slug) {
      params.delete('category'); // Toggle baseline state if selected twice
    } else {
      params.set('category', slug);
    }
    router.push(`/search?${params.toString()}`);
  };

  return (
    <section className="w-full border-b border-[var(--border-subtle)] bg-[var(--surface-subtle)]/30 py-4 dark:bg-[var(--surface-lowest)]/20">
      <div className="max-w-7xl mx-auto px-4">
        {/* Horizontal Navigation Shell with overflow management scroll lines */}
        <div 
          className="flex items-center space-x-3 overflow-x-auto pb-2 scrollbar-none"
          role="tablist"
          aria-label="Filter listings by industry category mapping"
        >
          {CATEGORIES.map((cat) => {
            const isSelected = activeCategory === cat.value;
            return (
              <button
                key={cat.value}
                role="tab"
                aria-selected={isSelected}
                onClick={() => handleCategorySelection(cat.value)}
                className={`flex min-h-[44px] min-w-[44px] shrink-0 items-center justify-center rounded-xl border px-4 py-2.5 text-xs font-bold tracking-tight transition-all duration-200 focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-indigo-400 focus-visible:ring-offset-1 focus-visible:ring-offset-[var(--surface-base)] ${
                  isSelected
                    ? 'border-indigo-500 bg-indigo-500/10 text-indigo-400 shadow-sm'
                    : 'border-[var(--border-default)] bg-[var(--surface-subtle)] text-[var(--text-secondary)] hover:border-[var(--border-strong)] hover:text-[var(--text-primary)] dark:bg-[var(--surface-raised)]'
                }`}
              >
                {(() => {
                  const IconComponent = CATEGORY_ICONS[cat.icon];
                  return IconComponent 
                    ? <IconComponent className="mr-1.5 w-4 h-4 shrink-0" aria-hidden="true" />
                    : null;
                })()}
                {cat.label}
              </button>
            );
          })}
        </div>
      </div>
    </section>
  );
}
