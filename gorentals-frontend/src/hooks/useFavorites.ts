'use client';

import { useState, useEffect, useCallback } from 'react';
import { supabase } from '@/lib/supabase';
import type { Listing } from '@/types';

export interface FavoriteDto {
  id: string;
  listing: Listing;
  createdAt: string;
}

const FAVORITES_CHANGED_EVENT = 'gorentls:favorites-changed';
const STORAGE_KEY = 'gorentls:favorites';

function loadFromStorage(): FavoriteDto[] {
  if (typeof window === 'undefined') return [];
  try {
    const raw = localStorage.getItem(STORAGE_KEY);
    return raw ? JSON.parse(raw) : [];
  } catch {
    return [];
  }
}

function saveToStorage(favs: FavoriteDto[]) {
  if (typeof window === 'undefined') return;
  try {
    localStorage.setItem(STORAGE_KEY, JSON.stringify(favs));
  } catch {}
}

// Global cache shared in memory for instant optimistic response
let globalFavoritesCache: FavoriteDto[] = [];
let isCacheLoaded = false;

function notifyFavoritesChanged() {
  saveToStorage(globalFavoritesCache);
  if (typeof window !== 'undefined') {
    window.dispatchEvent(new CustomEvent(FAVORITES_CHANGED_EVENT, { detail: globalFavoritesCache }));
  }
}

export function useFavorites() {
  const [favorites, setFavorites] = useState<FavoriteDto[]>(() => {
    if (globalFavoritesCache.length > 0) return globalFavoritesCache;
    const fromStorage = loadFromStorage();
    if (fromStorage.length > 0) {
      globalFavoritesCache = fromStorage;
      return fromStorage;
    }
    return [];
  });
  const [loading, setLoading] = useState(!isCacheLoaded);
  const [error, setError] = useState<string | null>(null);

  const refetch = useCallback(async () => {
    try {
      const { data: { user } } = await supabase.auth.getUser();
      if (!user) {
        globalFavoritesCache = [];
        isCacheLoaded = true;
        setFavorites([]);
        setLoading(false);
        notifyFavoritesChanged();
        return;
      }
      
      setLoading(true);
      setError(null);

      const { data, error: err } = await supabase
        .from('favorites')
        .select(`
          id, created_at,
          listings (
            *, users (id, full_name, email)
          )
        `)
        .eq('user_id', user.id)
        .order('created_at', { ascending: false });

      if (err) throw err;

      const mapped: FavoriteDto[] = (data || []).map((f: any) => ({
        id: String(f.id),
        listing: f.listings as Listing,
        createdAt: f.created_at,
      }));

      globalFavoritesCache = mapped;
      isCacheLoaded = true;
      setFavorites(mapped);
      notifyFavoritesChanged();
    } catch (err: unknown) {
      const _err = err as { message?: string };
      setError(_err?.message ?? 'Failed to load favorites.');
    } finally {
      setLoading(false);
    }
  }, []);

  useEffect(() => {
    if (!isCacheLoaded) {
      refetch();
    }

    const handleSync = (e: Event) => {
      const customEvent = e as CustomEvent<FavoriteDto[]>;
      if (customEvent.detail) {
        setFavorites(customEvent.detail);
      }
    };

    if (typeof window !== 'undefined') {
      window.addEventListener(FAVORITES_CHANGED_EVENT, handleSync);
    }

    return () => {
      if (typeof window !== 'undefined') {
        window.removeEventListener(FAVORITES_CHANGED_EVENT, handleSync);
      }
    };
  }, [refetch]);

  const addFavorite = async (listingId: string) => {
    const { data: { user } } = await supabase.auth.getUser();
    if (!user) return false;

    // OPTIMISTIC UPDATE: Add placeholder immediately
    const tempId = `temp-${Date.now()}`;
    const prevCache = [...globalFavoritesCache];
    const optimisticFav: FavoriteDto = {
      id: tempId,
      listing: { id: listingId } as Listing,
      createdAt: new Date().toISOString(),
    };

    globalFavoritesCache = [...prevCache, optimisticFav];
    setFavorites(globalFavoritesCache);
    notifyFavoritesChanged();

    try {
      const { data, error: err } = await supabase
        .from('favorites')
        .insert({ user_id: user.id, listing_id: listingId })
        .select('id, created_at, listings(*)')
        .single();

      if (err) throw err;

      // Replace temp item with real DB item
      globalFavoritesCache = globalFavoritesCache.map(f =>
        f.id === tempId
          ? { id: String(data.id), listing: (data as any).listings as Listing, createdAt: data.created_at }
          : f
      );
      setFavorites(globalFavoritesCache);
      notifyFavoritesChanged();
      return true;
    } catch (err) {
      console.error('[useFavorites] addFavorite failed:', err);
      // ROLLBACK on failure
      globalFavoritesCache = prevCache;
      setFavorites(prevCache);
      notifyFavoritesChanged();
      return false;
    }
  };

  const removeFavorite = async (listingId: string) => {
    const { data: { user } } = await supabase.auth.getUser();
    if (!user) return false;

    // OPTIMISTIC UPDATE: Remove immediately
    const prevCache = [...globalFavoritesCache];
    globalFavoritesCache = prevCache.filter(f => f.listing?.id !== listingId);
    setFavorites(globalFavoritesCache);
    notifyFavoritesChanged();

    try {
      const { error: err } = await supabase
        .from('favorites')
        .delete()
        .eq('user_id', user.id)
        .eq('listing_id', listingId);

      if (err) throw err;
      return true;
    } catch (err) {
      console.error('[useFavorites] removeFavorite failed:', err);
      // ROLLBACK on failure
      globalFavoritesCache = prevCache;
      setFavorites(prevCache);
      notifyFavoritesChanged();
      return false;
    }
  };

  return { favorites, loading, error, refetch, addFavorite, removeFavorite };
}
