import { NextRequest, NextResponse } from 'next/server';
import { revalidatePath } from 'next/cache';
import { z } from 'zod';
import { resolveAuthenticatedAdmin } from '@/lib/compliance/server-auth';
import { getSupabaseAdminClient } from '@/lib/supabase';

export const dynamic = 'force-dynamic';
export const revalidate = 0;

const ALLOWED_STATUSES = ['APPROVED', 'PENDING_REVIEW', 'DISPUTED', 'HIDDEN', 'ARCHIVED', 'REJECTED'] as const;

const moderateBodySchema = z.object({
  reviewId: z.string().uuid('Invalid reviewId'),
  status: z.enum(ALLOWED_STATUSES),
});

/**
 * GET /api/admin/reviews
 * - With `?namesFor=uuid1,uuid2,...`: returns { success: true, names: Record<string, string> }
 * - Otherwise returns paginated/filtered admin reviews list with reviewer & reviewee names
 */
export async function GET(req: NextRequest) {
  const { context, errorResponse } = await resolveAuthenticatedAdmin(req);
  if (errorResponse || !context) {
    return errorResponse || NextResponse.json({ success: false, error: 'Unauthorized' }, { status: 401 });
  }

  const admin = getSupabaseAdminClient();
  const url = new URL(req.url);
  const namesFor = url.searchParams.get('namesFor');

  if (namesFor !== null) {
    const uuidRe = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i;
    const ids = Array.from(
      new Set(
        namesFor
          .split(',')
          .map((s) => s.trim())
          .filter((s) => uuidRe.test(s))
      )
    );
    const names: Record<string, string> = {};
    for (let i = 0; i < ids.length; i += 100) {
      const batch = ids.slice(i, i + 100);
      const { data: users, error } = await admin
        .from('users')
        .select('id, full_name')
        .in('id', batch);
      if (error) {
        return NextResponse.json({ success: false, error: 'Failed to resolve review user names' }, { status: 500 });
      }
      for (const u of users || []) {
        if (u?.id && u?.full_name) {
          names[String(u.id)] = String(u.full_name);
        }
      }
    }
    return NextResponse.json({ success: true, names });
  }

  const page = Math.max(0, Number.parseInt(url.searchParams.get('page') || '0', 10) || 0);
  const pageSize = Math.min(100, Math.max(1, Number.parseInt(url.searchParams.get('pageSize') || '20', 10) || 20));
  const filter = (url.searchParams.get('filter') || 'ALL').toUpperCase();
  const from = page * pageSize;
  const to = from + pageSize - 1;

  let query = admin
    .from('reviews')
    .select(
      `
      *,
      reviewer:users!reviews_reviewer_id_fkey(id, full_name, email),
      reviewee:users!reviews_reviewee_id_fkey(id, full_name, email)
    `,
      { count: 'exact' }
    )
    .order('created_at', { ascending: false })
    .range(from, to);

  if (filter === 'DISPUTED' || filter === 'PENDING_REVIEW' || filter === 'APPROVED') {
    query = query.eq('moderation_status', filter);
  } else if (filter === 'HIDDEN_ARCHIVED') {
    query = query.in('moderation_status', ['HIDDEN', 'ARCHIVED', 'REJECTED']);
  }

  const { data, count, error } = await query;
  if (error) {
    return NextResponse.json({ success: false, error: 'Failed to load reviews' }, { status: 500 });
  }

  const totalCount = count || 0;
  return NextResponse.json({
    success: true,
    reviews: data || [],
    totalCount,
    totalPages: Math.ceil(totalCount / pageSize),
  });
}

export async function PATCH(req: NextRequest) {
  const { context, errorResponse } = await resolveAuthenticatedAdmin(req);
  if (errorResponse || !context) {
    return errorResponse || NextResponse.json({ success: false, error: 'Unauthorized' }, { status: 401 });
  }

  const body = await req.json().catch(() => null);
  const parsed = moderateBodySchema.safeParse(body);
  if (!parsed.success) {
    return NextResponse.json(
      { success: false, error: parsed.error.issues[0]?.message || 'Invalid moderation request' },
      { status: 400 }
    );
  }

  const admin = getSupabaseAdminClient();
  const { data: review, error } = await admin
    .from('reviews')
    .update({ moderation_status: parsed.data.status })
    .eq('id', parsed.data.reviewId)
    .select(
      `
      *,
      reviewer:users!reviews_reviewer_id_fkey(id, full_name, email),
      reviewee:users!reviews_reviewee_id_fkey(id, full_name, email)
    `
    )
    .single();

  if (error || !review) {
    return NextResponse.json(
      { success: false, error: error?.message || 'Failed to update review moderation status' },
      { status: 500 }
    );
  }

  revalidatePath('/admin');
  return NextResponse.json({ success: true, review });
}
