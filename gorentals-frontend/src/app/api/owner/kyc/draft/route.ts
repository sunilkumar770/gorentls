// src/app/api/owner/kyc/draft/route.ts
import { NextRequest, NextResponse } from 'next/server';
import { getCurrentUser } from '@/lib/auth';
import { getSupabaseAdminClient } from '@/lib/supabase-admin';

export const dynamic = 'force-dynamic';
export const revalidate = 0;

/**
 * GET /api/owner/kyc/draft
 * Retrieves current KYC wizard draft state for authenticated user.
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
      console.error('[GET /api/owner/kyc/draft] Error fetching draft:', error);
      return NextResponse.json({ success: false, error: 'Failed to fetch draft' }, { status: 500 });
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
    const msg = err instanceof Error ? err.message : 'Internal server error';
    return NextResponse.json({ success: false, error: msg }, { status: 500 });
  }
}

/**
 * POST /api/owner/kyc/draft
 * Saves current step index and partial data to kyc_drafts.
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
      console.error('[POST /api/owner/kyc/draft] Upsert error:', error);
      return NextResponse.json({ success: false, error: 'Failed to persist draft' }, { status: 500 });
    }

    return NextResponse.json({ success: true, draft: data });
  } catch (err: unknown) {
    const msg = err instanceof Error ? err.message : 'Internal server error';
    return NextResponse.json({ success: false, error: msg }, { status: 500 });
  }
}
