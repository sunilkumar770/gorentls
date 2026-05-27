// src/app/api/owner/metrics/route.ts - High Performance Asynchronous Metrics Processing Engine
import { cookies } from 'next/headers';
import { createClient } from '@supabase/supabase-js';

function getSupabaseAdminClient() {
  return createClient(process.env.NEXT_PUBLIC_SUPABASE_URL!, process.env.SUPABASE_SERVICE_ROLE_KEY!);
}

export async function GET() {
  try {
    const cookieStore = await cookies();
    const token = cookieStore.get('gorentals_token')?.value;

    if (!token) {
      return Response.json({ error: 'Unauthenticated transaction request context' }, { status: 401 });
    }

    const supabaseAdmin = getSupabaseAdminClient();
    const { data: authData, error: authError } = await supabaseAdmin.auth.getUser(token);
    
    if (authError || !authData?.user?.id) {
      return Response.json({ error: 'Invalid or expired credentials token context' }, { status: 401 });
    }

    const ownerId = authData.user.id;

    // Execute aggregate operations across distinct structural tables concurrently via parallel thread processing
    const [listingsResponse, bookingsResponse] = await Promise.all([
      supabaseAdmin.from('listings').select('id').eq('owner_id', ownerId),
      supabaseAdmin.from('bookings').select('total_amount, status, listings!inner(owner_id)').eq('listings.owner_id', ownerId)
    ]);

    if (listingsResponse.error) throw listingsResponse.error;
    if (bookingsResponse.error) throw bookingsResponse.error;

    const totalListings = listingsResponse.data?.length || 0;
    const items = bookingsResponse.data || [];

    // Calculate dynamic dashboard financial metrics safely from transactional row entries
    const activeRentalsCount = items.filter(b => ['CONFIRMED', 'IN_USE', 'ACTIVE'].includes(b.status || '')).length;
    const generatedRevenue = items
      .filter(b => ['CONFIRMED', 'IN_USE', 'ACTIVE', 'COMPLETED'].includes(b.status || ''))
      .reduce((sum, b) => sum + (Number(b.total_amount) || 0), 0);

    return Response.json({
      success: true,
      metrics: {
        totalListings,
        activeRentalsCount,
        grossEarnings: generatedRevenue,
        platformFeesCollected: Math.round(generatedRevenue * 0.10)
      }
    }, { status: 200 });

  } catch (err: any) {
    console.error('[API ARCHITECTURE EXCEPTION] Failed to process asynchronous metrics calculations:', err.message || err);
    return Response.json({ error: 'Internal pipeline metrics processing failure' }, { status: 500 });
  }
}
