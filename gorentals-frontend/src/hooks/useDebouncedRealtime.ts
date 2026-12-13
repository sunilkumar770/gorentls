// gorentals-frontend/src/hooks/useDebouncedRealtime.ts
'use client';

import { useEffect, useRef } from 'react';
import { supabase } from '@/lib/supabase';

export interface RealtimeTableSpec {
  table: string;
  event?: '*' | 'INSERT' | 'UPDATE' | 'DELETE';
  schema?: string;
}

/**
 * Coalesces bursty Supabase Postgres Realtime change events into a single trailing callback.
 */
export function useDebouncedRealtime(
  channelName: string,
  tables: RealtimeTableSpec[],
  onTrigger: () => void,
  enabled = true,
  delayMs = 1500
) {
  const callbackRef = useRef(onTrigger);
  useEffect(() => {
    callbackRef.current = onTrigger;
  }, [onTrigger]);

  const tablesKey = JSON.stringify(tables);

  useEffect(() => {
    if (!enabled) return;

    let timer: ReturnType<typeof setTimeout> | null = null;
    const schedule = () => {
      if (timer) clearTimeout(timer);
      timer = setTimeout(() => {
        timer = null;
        callbackRef.current();
      }, delayMs);
    };

    const parsedTables: RealtimeTableSpec[] = JSON.parse(tablesKey);
    let channel = supabase.channel(channelName);

    for (const t of parsedTables) {
      channel = channel.on(
        'postgres_changes',
        { event: t.event ?? '*', schema: t.schema ?? 'public', table: t.table },
        schedule
      );
    }

    channel.subscribe();

    return () => {
      if (timer) clearTimeout(timer);
      supabase.removeChannel(channel);
    };
  }, [channelName, tablesKey, enabled, delayMs]);
}
