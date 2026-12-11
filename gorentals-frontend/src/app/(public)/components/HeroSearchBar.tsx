'use client';

import { useState, type FormEvent } from 'react';
import { useRouter } from 'next/navigation';
import { MapPin, Car, ShieldCheck, Search } from 'lucide-react';

const HERO_CITIES = [
  { label: 'Hyderabad', value: 'Hyderabad' },
  { label: 'Bengaluru', value: 'Bengaluru' },
  { label: 'Chennai', value: 'Chennai' },
  { label: 'Mumbai', value: 'Mumbai' },
  { label: 'Goa', value: 'Goa' },
  { label: 'Visakhapatnam', value: 'Visakhapatnam' },
  { label: 'Vijayawada', value: 'Vijayawada' },
  { label: 'All Cities', value: 'ALL' },
] as const;

const HERO_CATEGORIES = [
  { label: 'All Vehicles', value: '' },
  { label: 'Cars & SUVs', value: 'cars' },
  { label: 'Bikes & Scooters', value: 'bikes' },
  { label: 'Tempo Travellers', value: 'tempo_travellers' },
  { label: 'Mini Buses', value: 'mini_buses' },
  { label: 'Tourist Coaches', value: 'buses' },
] as const;

const HERO_RENTAL_MODES = [
  { label: 'Any Mode', value: '' },
  { label: 'Self-Drive', value: 'SELF_DRIVE' },
  { label: 'With Driver', value: 'WITH_DRIVER' },
] as const;

export function HeroSearchBar() {
  const router = useRouter();
  const [city, setCity] = useState<string>('Hyderabad');
  const [category, setCategory] = useState<string>('');
  const [rentalMode, setRentalMode] = useState<string>('');

  const handleSubmit = (e: FormEvent<HTMLFormElement>) => {
    e.preventDefault();
    const params = new URLSearchParams();
    if (city) params.set('city', city);
    if (category) params.set('category', category);
    if (rentalMode) params.set('rental_mode', rentalMode);
    const qs = params.toString();
    router.push('/search' + (qs ? `?${qs}` : ''));
  };

  return (
    <form
      onSubmit={handleSubmit}
      className="w-full max-w-2xl rounded-2xl border border-border-subtle bg-surface-lowest p-2.5 sm:p-3 shadow-lg"
    >
      <div className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-[1fr_1fr_1fr_auto] gap-2 items-stretch">
        <label className="relative flex items-center gap-2 rounded-xl border border-border-subtle bg-surface-base px-3 min-w-0 focus-within:ring-2 focus-within:ring-brand-primary">
          <MapPin className="w-4 h-4 text-brand-primary shrink-0" aria-hidden="true" />
          <select
            value={city}
            onChange={(e) => setCity(e.target.value)}
            aria-label="Select city"
            className="w-full min-w-0 min-h-[44px] bg-transparent text-sm font-semibold text-text-primary outline-none cursor-pointer truncate"
          >
            {HERO_CITIES.map((c) => (
              <option key={c.label} value={c.value} className="bg-surface-lowest text-text-primary">
                {c.label}
              </option>
            ))}
          </select>
        </label>

        <label className="relative flex items-center gap-2 rounded-xl border border-border-subtle bg-surface-base px-3 min-w-0 focus-within:ring-2 focus-within:ring-brand-primary">
          <Car className="w-4 h-4 text-brand-primary shrink-0" aria-hidden="true" />
          <select
            value={category}
            onChange={(e) => setCategory(e.target.value)}
            aria-label="Select vehicle type"
            className="w-full min-w-0 min-h-[44px] bg-transparent text-sm font-semibold text-text-primary outline-none cursor-pointer truncate"
          >
            {HERO_CATEGORIES.map((c) => (
              <option key={c.label} value={c.value} className="bg-surface-lowest text-text-primary">
                {c.label}
              </option>
            ))}
          </select>
        </label>

        <label className="relative flex items-center gap-2 rounded-xl border border-border-subtle bg-surface-base px-3 min-w-0 focus-within:ring-2 focus-within:ring-brand-primary sm:col-span-2 lg:col-span-1">
          <ShieldCheck className="w-4 h-4 text-brand-primary shrink-0" aria-hidden="true" />
          <select
            value={rentalMode}
            onChange={(e) => setRentalMode(e.target.value)}
            aria-label="Select rental mode"
            className="w-full min-w-0 min-h-[44px] bg-transparent text-sm font-semibold text-text-primary outline-none cursor-pointer truncate"
          >
            {HERO_RENTAL_MODES.map((m) => (
              <option key={m.label} value={m.value} className="bg-surface-lowest text-text-primary">
                {m.label}
              </option>
            ))}
          </select>
        </label>

        <button
          type="submit"
          data-testid="hero-search-submit"
          className="inline-flex items-center justify-center gap-2 px-5 min-h-[44px] rounded-xl bg-brand-primary text-white text-sm font-bold hover:bg-brand-hover transition-colors shadow-sm active:scale-[0.98] whitespace-nowrap sm:col-span-2 lg:col-span-1 cursor-pointer"
        >
          <Search className="w-4 h-4 shrink-0" aria-hidden="true" />
          <span>Search Fleet</span>
        </button>
      </div>
    </form>
  );
}
