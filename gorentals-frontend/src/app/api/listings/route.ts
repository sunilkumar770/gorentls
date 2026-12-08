import { NextRequest, NextResponse } from 'next/server';
import { getSupabaseAdminClient } from '@/lib/supabase';
import { requireSession } from '@/lib/auth/requireSession';

export const dynamic = 'force-dynamic';

export async function GET(req: NextRequest) {
  try {
    const { searchParams } = new URL(req.url);
    const category = searchParams.get('category');
    const city = searchParams.get('city');
    const minPrice = searchParams.get('minPrice');
    const maxPrice = searchParams.get('maxPrice');
    const search = searchParams.get('search');
    const rawPage = Number.parseInt(searchParams.get('page') || '1', 10);
    const rawLimit = Number.parseInt(searchParams.get('limit') || '20', 10);
    const page = Number.isFinite(rawPage) && rawPage >= 1 ? rawPage : 1;
    const limit = Number.isFinite(rawLimit) && rawLimit >= 1 ? Math.min(50, rawLimit) : 20;
    const offset = (page - 1) * limit;

    const supabase = getSupabaseAdminClient();
    let query = supabase
      .from('listings')
      .select('id, owner_id, title, description, category, price_per_day, security_deposit, images, city, location, is_published, status, specifications, created_at, updated_at', { count: 'exact' })
      .eq('status', 'active')
      .eq('is_published', true)
      .eq('is_available', true)
      .eq('is_bookable', true)
      .eq('verification_status', 'VERIFIED')
      .eq('owner_kyc_eligible', true);

    if (category && category !== 'all') {
      query = query.ilike('category', `%${category}%`);
    }

    if (city) {
      query = query.ilike('city', `%${city}%`);
    }

    if (minPrice !== null && minPrice !== '' && Number.isFinite(Number(minPrice))) {
      query = query.gte('price_per_day', Number(minPrice));
    }

    if (maxPrice !== null && maxPrice !== '' && Number.isFinite(Number(maxPrice))) {
      query = query.lte('price_per_day', Number(maxPrice));
    }

    if (search && search.trim().length > 0) {
      const sanitizedSearch = search.trim().replace(/[\\,().*%]/g, '');
      if (sanitizedSearch.length > 0) {
        query = query.or(`title.ilike.%${sanitizedSearch}%,description.ilike.%${sanitizedSearch}%`);
      }
    }

    query = query.order('created_at', { ascending: false }).range(offset, offset + limit - 1);

    const { data: listings, error, count } = await query;

    if (error) {
      console.error('[GET /api/listings] Database query error:', error);
      return NextResponse.json({ error: 'Database Error', message: 'Failed to fetch listings' }, { status: 500 });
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
    return NextResponse.json({ error: 'Internal Server Error', message: 'Internal server error' }, { status: 500 });
  }
}

export async function POST(req: Request) {
  try {
    const { session, errorResponse } = await requireSession(req, {
      allowedRoles: ['OWNER', 'ADMIN', 'SUPER_ADMIN'],
    });
    if (errorResponse || !session) {
      return errorResponse || NextResponse.json({ error: 'Unauthorized', message: 'Authentication required' }, { status: 401 });
    }

    let body: any;
    try {
      body = await req.json();
    } catch {
      return NextResponse.json({ error: 'Bad Request', message: 'Invalid JSON request payload' }, { status: 400 });
    }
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
      owner_id: session.userId,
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
      return NextResponse.json({ error: 'Database Error', message: 'Failed to create listing' }, { status: 500 });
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
    return NextResponse.json({ error: 'Internal Server Error', message: 'Internal server error' }, { status: 500 });
  }
}
