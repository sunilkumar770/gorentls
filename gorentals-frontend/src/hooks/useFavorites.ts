'use client';

import { useState, useEffect, useCallback } from 'react';
import { supabase } from '@/lib/supabase';
import type { Listing } from '@/types';

export interface FavoriteDto {
  id: string;
  listing: Listing;
  createdAt: string;
}

export function useFavorites() {
  const [favorites, setFavorites] = useState<FavoriteDto[]>([]);
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState<string | null>(null);

  const refetch = useCallback(async () => {
    try {
      const { data: { user } } = await supabase.auth.getUser();
      if (!user) {
        setFavorites([]);
        setLoading(false);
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
      setFavorites((data || []).map((f: any) => ({
        id: String(f.id),
        listing: f.listings as Listing,
        createdAt: f.created_at,
      })));
    } catch (err: unknown) {
      const _err = err as { message?: string };
      setError(_err?.message ?? 'Failed to load favorites.');
    } finally {
      setLoading(false);
    }
  }, []);

  useEffect(() => { refetch(); }, [refetch]);

  const addFavorite = async (listingId: string) => {
    try {
      const { data: { user } } = await supabase.auth.getUser();
      if (!user) return false;
      const { data, error: err } = await supabase
        .from('favorites')
        .insert({ user_id: user.id, listing_id: listingId })
        .select('id, created_at, listings(*)')
        .single();
      if (err) throw err;
      setFavorites(prev => [...prev, { id: String(data.id), listing: (data as any).listings as Listing, createdAt: data.created_at }]);
      return true;
    } catch (err) {
      console.error('[useFavorites] addFavorite failed:', err);
      return false;
    }
  };

  const removeFavorite = async (listingId: string) => {
    try {
      const { data: { user } } = await supabase.auth.getUser();
      if (!user) return false;
      const { error: err } = await supabase
        .from('favorites')
        .delete()
        .eq('user_id', user.id)
        .eq('listing_id', listingId);
      if (err) throw err;
      setFavorites(prev => prev.filter(f => f.listing?.id !== listingId));
      return true;
    } catch (err) {
      console.error('[useFavorites] removeFavorite failed:', err);
      return false;
    }
  };

  return { favorites, loading, error, refetch, addFavorite, removeFavorite };
}
