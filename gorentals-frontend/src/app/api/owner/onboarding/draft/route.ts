// src/app/api/owner/onboarding/draft/route.ts
// Onboarding Draft Management with Optimistic Concurrency Control
// Enforces: 401 on unauthenticated, 409 Conflict on stale revision, atomic revision increments.

import { NextRequest, NextResponse } from 'next/server';
import { resolveAuthenticatedOwner } from '@/lib/compliance/server-auth';
import { OnboardingDraftPayloadSchema } from '@/lib/compliance/schemas';
import { getSupabaseAdminClient } from '@/lib/supabase-admin';

export const dynamic = 'force-dynamic';
export const revalidate = 0;

/**
 * GET /api/owner/onboarding/draft
 * Retrieves current onboarding draft and revision for the authenticated owner.
 */
export async function GET(req: NextRequest) {
  const { context, errorResponse } = await resolveAuthenticatedOwner(req);
  if (errorResponse) return errorResponse;
  if (!context) {
    return NextResponse.json({ success: false, error: 'Unauthorized' }, { status: 401 });
  }

  const adminClient = getSupabaseAdminClient();

  try {
    const { data: draft, error } = await adminClient
      .from('owner_onboarding_drafts')
      .select('*')
      .eq('owner_id', context.ownerId)
      .maybeSingle();

    if (error) {
      console.error('[GET /api/owner/onboarding/draft] DB error:', error);
      return NextResponse.json({ success: false, error: 'Failed to retrieve draft' }, { status: 500 });
    }

    if (!draft) {
      return NextResponse.json({
        success: true,
        draft: {
          draftRevision: 1,
          currentStep: 'INITIAL',
          stepIndex: 1,
          data: {},
        },
      });
    }

    return NextResponse.json({
      success: true,
      draft: {
        id: draft.id,
        draftRevision: Number(draft.revision),
        currentStep: draft.current_step,
        data: draft.payload || {},
        updatedAt: draft.updated_at,
      },
    });
  } catch (err: any) {
    console.error('[GET /api/owner/onboarding/draft] Unexpected error:', err);
    return NextResponse.json({ success: false, error: 'Internal server error' }, { status: 500 });
  }
}

/**
 * POST /api/owner/onboarding/draft
 * Replaces draft payload with optimistic concurrency control.
 * Checks draftRevision: if incoming != stored revision, returns 409 Conflict.
 * On match, increments revision (revision + 1).
 */
/**
 * Sanitizes draft payload to guarantee Master Rule 5: Zero plaintext bank account storage.
 */
function sanitizeDraftPayload(data: Record<string, any>): Record<string, any> {
  if (!data || typeof data !== 'object') return data;
  const sanitized = { ...data };
  if (sanitized.bankAccount && typeof sanitized.bankAccount === 'object') {
    sanitized.bankAccount = {
      ...sanitized.bankAccount,
      accountNumber: '',
      confirmAccountNumber: '',
    };
  }
  return sanitized;
}

export async function POST(req: NextRequest) {
  const { context, errorResponse } = await resolveAuthenticatedOwner(req);
  if (errorResponse) return errorResponse;
  if (!context) {
    return NextResponse.json({ success: false, error: 'Unauthorized' }, { status: 401 });
  }

  let body: any;
  try {
    body = await req.json();
  } catch {
    return NextResponse.json({ success: false, error: 'Invalid JSON request payload' }, { status: 400 });
  }

  const parsed = OnboardingDraftPayloadSchema.safeParse(body);
  if (!parsed.success) {
    return NextResponse.json(
      { success: false, error: 'Validation failed', details: parsed.error.issues },
      { status: 400 }
    );
  }

  const { draftRevision, stepIndex, data } = parsed.data;
  const cleanData = sanitizeDraftPayload(data);
  const adminClient = getSupabaseAdminClient();

  try {
    const { data: existingDraft, error: fetchError } = await adminClient
      .from('owner_onboarding_drafts')
      .select('*')
      .eq('owner_id', context.ownerId)
      .maybeSingle();

    if (fetchError) {
      console.error('[POST /api/owner/onboarding/draft] Query error:', fetchError);
      return NextResponse.json({ success: false, error: 'Failed to query existing draft' }, { status: 500 });
    }

    if (!existingDraft) {
      // If client requests revision > 1 when no draft exists, reject with 409 Conflict
      if (draftRevision > 1) {
        return NextResponse.json(
          {
            success: false,
            error: 'Conflict: Draft revision mismatch. No existing draft found.',
            currentRevision: 0,
          },
          { status: 409 }
        );
      }

      // First draft creation: allow baseline revision 0 or 1
      const initialRevision = draftRevision === 0 ? 1 : draftRevision;
      const { data: newDraft, error: insertError } = await adminClient
        .from('owner_onboarding_drafts')
        .insert({
          owner_id: context.ownerId,
          payload: cleanData,
          revision: initialRevision,
          current_step: stepIndex ? String(stepIndex) : 'INITIAL',
          updated_at: new Date().toISOString(),
        })
        .select('*')
        .single();

      if (insertError) {
        console.error('[POST /api/owner/onboarding/draft] Insert error:', insertError);
        return NextResponse.json({ success: false, error: 'Failed to save draft' }, { status: 500 });
      }

      return NextResponse.json({
        success: true,
        draftRevision: Number(newDraft.revision),
        currentStep: newDraft.current_step,
        data: newDraft.payload,
      });
    }

    // Optimistic Concurrency Check
    const storedRevision = Number(existingDraft.revision);
    if (draftRevision !== storedRevision) {
      return NextResponse.json(
        {
          success: false,
          error: 'Conflict: Draft has been modified in another session. Please reload the latest revision.',
          currentRevision: storedRevision,
        },
        { status: 409 }
      );
    }

    // Revision matches: update payload and increment revision
    const nextRevision = storedRevision + 1;
    const { data: updatedDraft, error: updateError } = await adminClient
      .from('owner_onboarding_drafts')
      .update({
        payload: cleanData,
        revision: nextRevision,
        current_step: stepIndex ? String(stepIndex) : existingDraft.current_step,
        updated_at: new Date().toISOString(),
      })
      .eq('id', existingDraft.id)
      .eq('revision', storedRevision) // Extra DB-level atomic safeguard
      .select('*')
      .single();

    if (updateError) {
      if ((updateError as any).code === 'PGRST116') {
        const { data: latest } = await adminClient
          .from('owner_onboarding_drafts')
          .select('revision')
          .eq('owner_id', context.ownerId)
          .maybeSingle();

        return NextResponse.json(
          {
            success: false,
            error: 'Conflict: Draft has been modified in another session. Please reload the latest revision.',
            currentRevision: latest ? Number(latest.revision) : storedRevision + 1,
          },
          { status: 409 }
        );
      }
      console.error('[POST /api/owner/onboarding/draft] Update error:', updateError);
      return NextResponse.json({ success: false, error: 'Failed to update draft' }, { status: 500 });
    }

    return NextResponse.json({
      success: true,
      draftRevision: Number(updatedDraft.revision),
      currentStep: updatedDraft.current_step,
      data: updatedDraft.payload,
    });
  } catch (err: any) {
    console.error('[POST /api/owner/onboarding/draft] Unexpected error:', err);
    return NextResponse.json({ success: false, error: 'Internal server error' }, { status: 500 });
  }
}

/**
 * PATCH /api/owner/onboarding/draft
 * Partially merges incoming data with existing draft payload.
 * Checks draftRevision: if incoming != stored revision, returns 409 Conflict.
 * On match, merges payload and increments revision (revision + 1).
 */
export async function PATCH(req: NextRequest) {
  const { context, errorResponse } = await resolveAuthenticatedOwner(req);
  if (errorResponse) return errorResponse;
  if (!context) {
    return NextResponse.json({ success: false, error: 'Unauthorized' }, { status: 401 });
  }

  let body: any;
  try {
    body = await req.json();
  } catch {
    return NextResponse.json({ success: false, error: 'Invalid JSON request payload' }, { status: 400 });
  }

  const parsed = OnboardingDraftPayloadSchema.safeParse(body);
  if (!parsed.success) {
    return NextResponse.json(
      { success: false, error: 'Validation failed', details: parsed.error.issues },
      { status: 400 }
    );
  }

  const { draftRevision, stepIndex, data } = parsed.data;
  const cleanData = sanitizeDraftPayload(data);
  const adminClient = getSupabaseAdminClient();

  try {
    const { data: existingDraft, error: fetchError } = await adminClient
      .from('owner_onboarding_drafts')
      .select('*')
      .eq('owner_id', context.ownerId)
      .maybeSingle();

    if (fetchError) {
      console.error('[PATCH /api/owner/onboarding/draft] Query error:', fetchError);
      return NextResponse.json({ success: false, error: 'Failed to query existing draft' }, { status: 500 });
    }

    if (!existingDraft) {
      // If client requests revision > 1 when no draft exists, reject with 409 Conflict
      if (draftRevision > 1) {
        return NextResponse.json(
          {
            success: false,
            error: 'Conflict: Draft revision mismatch. No existing draft found.',
            currentRevision: 0,
          },
          { status: 409 }
        );
      }

      // First draft creation if none exists
      const initialRevision = draftRevision === 0 ? 1 : draftRevision;
      const { data: newDraft, error: insertError } = await adminClient
        .from('owner_onboarding_drafts')
        .insert({
          owner_id: context.ownerId,
          payload: cleanData,
          revision: initialRevision,
          current_step: stepIndex ? String(stepIndex) : 'INITIAL',
          updated_at: new Date().toISOString(),
        })
        .select('*')
        .single();

      if (insertError) {
        console.error('[PATCH /api/owner/onboarding/draft] Insert error:', insertError);
        return NextResponse.json({ success: false, error: 'Failed to save draft' }, { status: 500 });
      }

      return NextResponse.json({
        success: true,
        draftRevision: Number(newDraft.revision),
        currentStep: newDraft.current_step,
        data: newDraft.payload,
      });
    }

    // Optimistic Concurrency Check
    const storedRevision = Number(existingDraft.revision);
    if (draftRevision !== storedRevision) {
      return NextResponse.json(
        {
          success: false,
          error: 'Conflict: Draft has been modified in another session. Please reload the latest revision.',
          currentRevision: storedRevision,
        },
        { status: 409 }
      );
    }

    // Merge existing payload with patch data
    const mergedPayload = {
      ...(existingDraft.payload || {}),
      ...cleanData,
    };

    const nextRevision = storedRevision + 1;
    const { data: updatedDraft, error: updateError } = await adminClient
      .from('owner_onboarding_drafts')
      .update({
        payload: mergedPayload,
        revision: nextRevision,
        current_step: stepIndex ? String(stepIndex) : existingDraft.current_step,
        updated_at: new Date().toISOString(),
      })
      .eq('id', existingDraft.id)
      .eq('revision', storedRevision)
      .select('*')
      .single();

    if (updateError) {
      if ((updateError as any).code === 'PGRST116') {
        const { data: latest } = await adminClient
          .from('owner_onboarding_drafts')
          .select('revision')
          .eq('owner_id', context.ownerId)
          .maybeSingle();

        return NextResponse.json(
          {
            success: false,
            error: 'Conflict: Draft has been modified in another session. Please reload the latest revision.',
            currentRevision: latest ? Number(latest.revision) : storedRevision + 1,
          },
          { status: 409 }
        );
      }
      console.error('[PATCH /api/owner/onboarding/draft] Update error:', updateError);
      return NextResponse.json({ success: false, error: 'Failed to merge draft' }, { status: 500 });
    }

    return NextResponse.json({
      success: true,
      draftRevision: Number(updatedDraft.revision),
      currentStep: updatedDraft.current_step,
      data: updatedDraft.payload,
    });
  } catch (err: any) {
    console.error('[PATCH /api/owner/onboarding/draft] Unexpected error:', err);
    return NextResponse.json({ success: false, error: 'Internal server error' }, { status: 500 });
  }
}
