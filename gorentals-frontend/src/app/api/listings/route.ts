import { NextRequest, NextResponse } from 'next/server';
import { getSupabaseAdminClient } from '@/lib/supabase';
import { verifyHybridRequestAuth } from '@/lib/auth/verifyHybridRequestAuth';

export const dynamic = 'force-dynamic';

export async function GET(req: NextRequest) {
  try {
    const { searchParams } = new URL(req.url);
    const category = searchParams.get('category');
    const city = searchParams.get('city');
    const minPrice = searchParams.get('minPrice');
    const maxPrice = searchParams.get('maxPrice');
    const search = searchParams.get('search');
    const page = Math.max(1, parseInt(searchParams.get('page') || '1', 10));
    const limit = Math.min(50, Math.max(1, parseInt(searchParams.get('limit') || '20', 10)));
    const offset = (page - 1) * limit;

    const supabase = getSupabaseAdminClient();
    let query = supabase
      .from('listings')
      .select('id, owner_id, title, description, category, price_per_day, security_deposit, images, city, location, is_published, status, specifications, created_at, updated_at', { count: 'exact' })
      .eq('is_published', true)
      .neq('status', 'deleted');

    if (category && category !== 'all') {
      query = query.ilike('category', `%${category}%`);
    }

    if (city) {
      query = query.ilike('city', `%${city}%`);
    }

    if (minPrice && !isNaN(Number(minPrice))) {
      query = query.gte('price_per_day', Number(minPrice));
    }

    if (maxPrice && !isNaN(Number(maxPrice))) {
      query = query.lte('price_per_day', Number(maxPrice));
    }

    if (search && search.trim().length > 0) {
      query = query.or(`title.ilike.%${search.trim()}%,description.ilike.%${search.trim()}%`);
    }

    query = query.order('created_at', { ascending: false }).range(offset, offset + limit - 1);

    const { data: listings, error, count } = await query;

    if (error) {
      console.error('[GET /api/listings] Database query error:', error);
      return NextResponse.json({ error: 'Database Error', message: error.message }, { status: 500 });
    }

    return NextResponse.json({
      success: true,
      page,
      limit,
      totalCount: count || 0,
      listings: listings || [],
    });
  } catch (err: any) {
    console.error('[GET /api/listings] Unexpected error:', err);
    return NextResponse.json({ error: 'Internal Server Error', message: err.message }, { status: 500 });
  }
}

export async function POST(req: Request) {
  try {
    const { auth, errorResponse } = await verifyHybridRequestAuth(req);
    if (errorResponse || !auth) {
      return errorResponse || NextResponse.json({ error: 'Unauthorized', message: 'Authentication required' }, { status: 401 });
    }

    if (auth.role !== 'OWNER' && auth.role !== 'ADMIN' && auth.role !== 'SUPER_ADMIN') {
      return NextResponse.json(
        { error: 'Forbidden', message: 'Only store owners or admins can create listings' },
        { status: 403 }
      );
    }

    const body = await req.json();
    const title = typeof body.title === 'string' ? body.title.trim() : '';
    const description = typeof body.description === 'string' ? body.description.trim() : '';
    const category = typeof body.category === 'string' ? body.category.trim() : 'other';
    const pricePerDay = Number(body.price_per_day ?? body.pricePerDay);
    const securityDeposit = Number(body.security_deposit ?? body.securityDeposit ?? 0);
    const images = Array.isArray(body.images) ? body.images.filter((img: any) => typeof img === 'string') : [];
    const city = typeof body.city === 'string' ? body.city.trim() : 'Hyderabad';
    const location = typeof body.location === 'string' ? body.location.trim() : city;
    const specifications = typeof body.specifications === 'object' && body.specifications !== null ? body.specifications : {};

    if (title.length < 3 || title.length > 120) {
      return NextResponse.json(
        { error: 'Bad Request', message: 'Title must be between 3 and 120 characters' },
        { status: 400 }
      );
    }

    if (description.length < 20) {
      return NextResponse.json(
        { error: 'Bad Request', message: 'Description must be at least 20 characters' },
        { status: 400 }
      );
    }

    if (isNaN(pricePerDay) || pricePerDay <= 0) {
      return NextResponse.json(
        { error: 'Bad Request', message: 'Daily rental price must be a positive number' },
        { status: 400 }
      );
    }

    if (isNaN(securityDeposit) || securityDeposit < 0) {
      return NextResponse.json(
        { error: 'Bad Request', message: 'Security deposit must be a non-negative number' },
        { status: 400 }
      );
    }

    const supabase = getSupabaseAdminClient();

    const newListing = {
      owner_id: auth.user.id,
      title,
      description,
      category,
      price_per_day: pricePerDay,
      security_deposit: securityDeposit,
      images,
      city,
      location,
      specifications,
      is_published: body.is_published === true,
      status: body.is_published === true ? 'active' : 'draft',
      created_at: new Date().toISOString(),
      updated_at: new Date().toISOString(),
    };

    const { data: created, error: insertErr } = await supabase
      .from('listings')
      .insert(newListing)
      .select('*')
      .single();

    if (insertErr) {
      console.error('[POST /api/listings] Insert failed:', insertErr);
      return NextResponse.json({ error: 'Database Error', message: insertErr.message }, { status: 500 });
    }

    return NextResponse.json(
      {
        success: true,
        listing: created,
      },
      { status: 201 }
    );
  } catch (err: any) {
    console.error('[POST /api/listings] Unexpected error:', err);
    return NextResponse.json({ error: 'Internal Server Error', message: err.message }, { status: 500 });
  }
}
