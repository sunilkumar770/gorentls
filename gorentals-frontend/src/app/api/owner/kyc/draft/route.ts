// src/app/api/owner/kyc/draft/route.ts
import { NextRequest, NextResponse } from 'next/server';
import { revalidatePath } from 'next/cache';
import { getCurrentUser } from '@/lib/auth';
import { getSupabaseAdminClient } from '@/lib/supabase-admin';

export const dynamic = 'force-dynamic';
export const revalidate = 0;

/**
 * GET /api/owner/kyc/draft
 * Retrieves current KYC wizard draft state for authenticated user.
 * Gracefully degrades if database table is not yet migrated.
 */
export async function GET() {
  try {
    const user = await getCurrentUser();
    if (!user || !user.id) {
      return NextResponse.json({ success: false, error: 'Unauthorized' }, { status: 401 });
    }

    const admin = getSupabaseAdminClient();
    const { data: draft, error } = await admin
      .from('kyc_drafts')
      .select('*')
      .eq('user_id', user.id)
      .maybeSingle();

    if (error) {
      console.error('[GET /api/owner/kyc/draft] Error fetching draft:', {
        code: error.code,
        message: error.message,
        details: error.details,
        hint: error.hint,
      });

      // Resilience: If table does not exist in schema (PGRST205 or 42P01), return 200 with draft: null and degraded: true
      if (error.code === 'PGRST205' || error.code === '42P01') {
        return NextResponse.json({
          success: true,
          draft: null,
          degraded: true,
          code: 'TABLE_NOT_FOUND',
        });
      }

      return NextResponse.json(
        { success: false, error: 'Failed to fetch draft', code: error.code || 'FETCH_FAILED' },
        { status: 500 }
      );
    }

    return NextResponse.json({
      success: true,
      draft: draft
        ? {
            currentStep: draft.current_step,
            stepData: draft.step_data,
            updatedAt: draft.updated_at,
          }
        : null,
    });
  } catch (err: unknown) {
    console.error('[GET /api/owner/kyc/draft] Uncaught exception:', err);
    return NextResponse.json({ success: false, error: 'Internal server error', code: 'INTERNAL_ERROR' }, { status: 500 });
  }
}

/**
 * POST /api/owner/kyc/draft
 * Saves current step index and partial data to kyc_drafts.
 * Returns distinct error codes (e.g. TABLE_NOT_FOUND) when schema migration is pending.
 */
export async function POST(req: NextRequest) {
  try {
    const user = await getCurrentUser();
    if (!user || !user.id) {
      return NextResponse.json({ success: false, error: 'Unauthorized' }, { status: 401 });
    }

    const body = await req.json();
    const { currentStep = 0, stepData = {} } = body;

    const admin = getSupabaseAdminClient();
    const { data, error } = await admin
      .from('kyc_drafts')
      .upsert(
        {
          user_id: user.id,
          current_step: currentStep,
          step_data: stepData,
          updated_at: new Date().toISOString(),
        },
        { onConflict: 'user_id' }
      )
      .select()
      .single();

    if (error) {
      console.error('[POST /api/owner/kyc/draft] Upsert error:', {
        code: error.code,
        message: error.message,
        details: error.details,
        hint: error.hint,
      });

      const isTableMissing = error.code === 'PGRST205' || error.code === '42P01';
      return NextResponse.json(
        {
          success: false,
          error: isTableMissing
            ? 'KYC draft storage table is not yet provisioned in the database schema.'
            : 'Failed to persist draft',
          code: isTableMissing ? 'TABLE_NOT_FOUND' : error.code || 'PERSIST_FAILED',
        },
        { status: isTableMissing ? 503 : 500 }
      );
    }

    revalidatePath('/dashboard');
    revalidatePath('/dashboard/kyc');

    return NextResponse.json({ success: true, draft: data });
  } catch (err: unknown) {
    console.error('[POST /api/owner/kyc/draft] Uncaught exception:', err);
    return NextResponse.json({ success: false, error: 'Internal server error', code: 'INTERNAL_ERROR' }, { status: 500 });
  }
}
