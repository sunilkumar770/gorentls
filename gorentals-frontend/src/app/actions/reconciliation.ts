'use server';

import { revalidatePath } from 'next/cache';
import { cookies } from 'next/headers';
import { getSupabaseServerClient, getSupabaseAdminClient } from '@/lib/supabase';
import { verifyAndParseToken, isTokenExpired } from '@/utils/jwt';
import { runReconciliationJob } from '@/services/reconciliationRunner';

async function getAuthToken() {
  const cookieStore = await cookies();
  return cookieStore.get('gorentals_token')?.value || cookieStore.get('token')?.value;
}

async function assertAdminCaller(token?: string): Promise<{ error: string } | { claims: any }> {
  let userId: string | null = null;
  let claims: any = null;

  if (token) {
    try {
      claims = await verifyAndParseToken(token);
    } catch {
      return { error: 'UNAUTHORIZED' };
    }
    if (!claims || !claims.sub || isTokenExpired(claims)) {
      return { error: 'UNAUTHORIZED' };
    }
    userId = claims.sub;
  } else {
    try {
      const { resolveServerAuthSession } = await import('@/lib/auth');
      const ssrSession = await resolveServerAuthSession();
      if (ssrSession?.userId) {
        userId = ssrSession.userId;
        claims = { sub: ssrSession.userId, email: ssrSession.email };
      }
    } catch {
      // ignore outside request context
    }
  }

  if (!userId) return { error: 'UNAUTHORIZED' };

  const supabaseAdmin = getSupabaseAdminClient();
  const { data: dbUser, error: dbErr } = await supabaseAdmin
    .from('users')
    .select('id, user_type, is_active')
    .eq('id', userId)
    .maybeSingle();

  if (dbErr || !dbUser) {
    return { error: 'UNAUTHORIZED' };
  }
  if (dbUser.is_active === false || dbUser.is_active === null) {
    return { error: 'FORBIDDEN: Account is inactive' };
  }
  const verifiedRole = String(dbUser.user_type || '').replace(/^ROLE_/, '').toUpperCase();
  if (verifiedRole !== 'ADMIN' && verifiedRole !== 'SUPER_ADMIN') {
    return { error: 'FORBIDDEN: Admin permissions required' };
  }
  return { claims };
}

export async function triggerReconciliationAction(): Promise<{ success?: boolean; data?: any; error?: string }> {
  try {
    const token = await getAuthToken();
    const authCheck = await assertAdminCaller(token);
    if ('error' in authCheck) return { error: authCheck.error };

    const data = await runReconciliationJob();
    revalidatePath('/admin');
    return { success: true, data };
  } catch (err) {
    return { error: err instanceof Error ? err.message : 'Failed to trigger reconciliation run' };
  }
}

export async function getReconciliationRunsAction(): Promise<any[]> {
  try {
    const token = await getAuthToken();
    const authCheck = await assertAdminCaller(token);
    if ('error' in authCheck) return [];

    const supabase = getSupabaseServerClient(token!);
    // Get unique observed_at timestamps representing recent runs (bounded)
    const { data: issues, error } = await supabase
      .from('payment_reconciliation_issues')
      .select('observed_at, resolved_at')
      .order('observed_at', { ascending: false })
      .limit(500);

    if (error) {
      console.error('getReconciliationRunsAction failed:', error);
      return [];
    }

    const uniqueDates = Array.from(new Set((issues || []).map(d => d.observed_at)));
    return uniqueDates.map((date, idx) => {
      const dateIssues = (issues || []).filter(d => d.observed_at === date);
      const totalMismatches = dateIssues.length;
      const unresolvedCount = dateIssues.filter(d => !d.resolved_at).length;
      
      return {
        id: `run_${idx}`,
        runDate: date,
        status: unresolvedCount > 0 ? 'MISMATCH' : 'SUCCESS',
        totalRecordsProcessed: totalMismatches,
        totalMismatches
      };
    }).sort((a,b) => new Date(b.runDate).getTime() - new Date(a.runDate).getTime());
  } catch (err) {
    console.error('getReconciliationRunsAction failed:', err);
    return [];
  }
}

export interface PaginatedReconciliationResults {
  content: any[];
  totalElements: number;
  totalPages: number;
  page: number;
  pageSize: number;
}

function mapReconciliationIssue(issue: any) {
  const dbAmount = Number(issue.db_amount);
  const gatewayAmount = Number(issue.gateway_amount);
  const amountMismatch = Math.abs(dbAmount - gatewayAmount) > 0.01;

  return {
    id: issue.id,
    entityType: 'PAYMENT',
    externalId: issue.payment?.razorpay_payment_id || 'N/A',
    internalId: issue.payment_id,
    discrepancyType: amountMismatch ? 'AMOUNT_MISMATCH' : 'STATUS_MISMATCH',
    externalAmount: gatewayAmount,
    internalAmount: dbAmount,
    externalStatus: issue.gateway_status || 'UNKNOWN',
    internalStatus: issue.db_status || 'UNKNOWN',
    resolved: issue.resolved_at !== null,
    resolvedAt: issue.resolved_at || '',
    notes: issue.notes || '',
    createdAt: issue.observed_at,
  };
}

export async function getReconciliationResultsAction(runId?: string): Promise<any[]> {
  try {
    const res = await getReconciliationResultsPaginatedAction(0, 100, runId);
    return res.content;
  } catch (err) {
    console.error('getReconciliationResultsAction failed:', err);
    return [];
  }
}

export async function getReconciliationResultsPaginatedAction(
  page = 0,
  pageSize = 20,
  runId?: string
): Promise<PaginatedReconciliationResults> {
  try {
    const token = await getAuthToken();
    const authCheck = await assertAdminCaller(token);
    if ('error' in authCheck) {
      return { content: [], totalElements: 0, totalPages: 0, page, pageSize };
    }

    const from = Math.max(0, page) * pageSize;
    const to = from + pageSize - 1;

    const supabase = getSupabaseServerClient(token!);
    let query = supabase
      .from('payment_reconciliation_issues')
      .select('*, payment:payments(*)', { count: 'exact' })
      .order('observed_at', { ascending: false })
      .range(from, to);

    if (runId && !runId.startsWith('run_')) {
      query = query.eq('observed_at', runId);
    }

    const { data: issues, count, error } = await query;

    if (error) {
      console.error('getReconciliationResultsPaginatedAction failed:', error);
      return { content: [], totalElements: 0, totalPages: 0, page, pageSize };
    }

    const totalElements = count || 0;
    return {
      content: (issues || []).map(mapReconciliationIssue),
      totalElements,
      totalPages: Math.ceil(totalElements / pageSize),
      page,
      pageSize,
    };
  } catch (err) {
    console.error('getReconciliationResultsPaginatedAction failed:', err);
    return { content: [], totalElements: 0, totalPages: 0, page, pageSize };
  }
}

export async function resolveReconciliationResultAction(resultId: string, notes: string): Promise<{ success?: boolean; data?: any; error?: string }> {
  try {
    const token = await getAuthToken();
    const authCheck = await assertAdminCaller(token);
    if ('error' in authCheck) return { error: authCheck.error };

    const supabase = getSupabaseServerClient(token!);
    const { data, error } = await supabase
      .from('payment_reconciliation_issues')
      .update({
        resolved_at: new Date().toISOString(),
        notes: notes
      })
      .eq('id', resultId)
      .select()
      .single();

    if (error) {
      console.error('[resolveReconciliationResultAction] failed:', error);
      return { error: error.message || 'Failed to resolve reconciliation result' };
    }

    revalidatePath('/admin');
    return { success: true, data };
  } catch (err) {
    return { error: err instanceof Error ? err.message : 'Failed to resolve reconciliation result' };
  }
}


