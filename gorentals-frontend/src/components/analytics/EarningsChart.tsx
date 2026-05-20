// src/components/analytics/EarningsChart.tsx
'use client';
import { useEffect, useState } from 'react';
import { AreaChart, Area, XAxis, YAxis, Tooltip, ResponsiveContainer, CartesianGrid } from 'recharts';
import { supabase } from '@/lib/supabase';
import { Loader2 } from 'lucide-react';

interface WeeklyStat { week: string; earnings: number; bookings: number; }

interface EarningsChartProps {
  data?: any[];
}

export function EarningsChart({ data: initialData }: EarningsChartProps) {
  const [data, setData] = useState<WeeklyStat[]>(initialData || []);
  const [loading, setLoading] = useState(!initialData);

  useEffect(() => {
    if (initialData && initialData.length > 0) {
      setData(initialData);
      setLoading(false);
      return;
    }

    async function fetchStats() {
      try {
        const { data: { user } } = await supabase.auth.getUser();
        if (!user) return;
        // Fetch last 8 weeks of completed bookings as owner
        const eightWeeksAgo = new Date();
        eightWeeksAgo.setDate(eightWeeksAgo.getDate() - 56);
        const { data: bookings } = await supabase
          .from('bookings')
          .select(`
            rental_amount,
            created_at,
            listings!inner (owner_id)
          `)
          .eq('listings.owner_id', user.id)
          .gte('created_at', eightWeeksAgo.toISOString())
          .in('status', ['COMPLETED', 'IN_USE', 'CONFIRMED']);

        if (!bookings || bookings.length === 0) {
          setData([
            { week: 'Wk 1', earnings: 0, bookings: 0 },
            { week: 'Wk 2', earnings: 0, bookings: 0 },
          ]);
          return;
        }

        // Group by week
        const weekMap: Record<string, { earnings: number; bookings: number }> = {};
        bookings.forEach((b: any) => {
          const date = new Date(b.created_at);
          const weekStart = new Date(date);
          weekStart.setDate(date.getDate() - date.getDay());
          const key = `Wk ${weekStart.toLocaleDateString('en-IN', { day: '2-digit', month: 'short' })}`;
          if (!weekMap[key]) weekMap[key] = { earnings: 0, bookings: 0 };
          weekMap[key].earnings += Number(b.rental_amount) || 0;
          weekMap[key].bookings += 1;
        });
        setData(Object.entries(weekMap).map(([week, stats]) => ({ week, ...stats })));
      } catch (err) {
        console.warn('[EarningsChart] fetch failed, using fallback data:', err);
        setData([
          { week: 'Wk 1', earnings: 0, bookings: 0 },
          { week: 'Wk 2', earnings: 0, bookings: 0 },
        ]);
      } finally {
        setLoading(false);
      }
    }
    fetchStats();
  }, [initialData]);

  if (loading) return <div className="flex justify-center py-12"><Loader2 className="animate-spin text-indigo-500 w-6 h-6"/></div>;

  return (
    <div className="bg-[var(--bg-card)] rounded-[var(--r-lg)] p-6 border border-[var(--border)] shadow-sm">
      <h3 className="font-bold text-[var(--text)] mb-6">Earnings Trend (8 Weeks)</h3>
      <ResponsiveContainer width="100%" height={220}>
        <AreaChart data={data} margin={{ top: 0, right: 0, left: -20, bottom: 0 }}>
          <defs>
            <linearGradient id="earningsGrad" x1="0" y1="0" x2="0" y2="1">
              <stop offset="5%" stopColor="#6366f1" stopOpacity={0.3}/>
              <stop offset="95%" stopColor="#6366f1" stopOpacity={0}/>
            </linearGradient>
          </defs>
          <CartesianGrid strokeDasharray="3 3" stroke="var(--border)" />
          <XAxis dataKey="week" tick={{ fontSize: 11, fill: 'var(--text-muted)' }} />
          <YAxis tick={{ fontSize: 11, fill: 'var(--text-muted)' }} tickFormatter={(v) => `₹${v}`} />
          <Tooltip 
            contentStyle={{ borderRadius: '12px', border: 'none', boxShadow: '0 4px 12px rgba(0,0,0,0.1)' }}
            formatter={(v: any) => [`₹${v?.toLocaleString('en-IN')}`, 'Earnings']} 
          />
          <Area type="monotone" dataKey="earnings" stroke="#6366f1" strokeWidth={2} fill="url(#earningsGrad)" />
        </AreaChart>
      </ResponsiveContainer>
    </div>
  );
}
