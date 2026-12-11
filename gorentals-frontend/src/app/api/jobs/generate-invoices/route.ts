import { NextResponse } from 'next/server';
import { getSupabaseAdminClient } from '@/lib/supabase';
import { verifyCronSecret } from '@/lib/cronAuth';

export async function GET(req: Request) {
  try {
    if (!verifyCronSecret(req)) {
      console.warn('[generate-invoices] Unauthorized access attempt blocked.');
      return NextResponse.json({ error: 'Unauthorized' }, { status: 401 });
    }
    const supabase = getSupabaseAdminClient();

    const { data: jobs, error: fetchErr } = await supabase
      .from('invoice_generation_jobs')
      .select('id, booking_id')
      .eq('status', 'PENDING')
      .limit(10);

    if (fetchErr) {
      console.error('[generate-invoices] Failed to fetch jobs:', fetchErr);
      return NextResponse.json({ error: 'Failed to fetch jobs' }, { status: 500 });
    }

    if (!jobs || jobs.length === 0) {
      return NextResponse.json({ success: true, message: 'No pending jobs' });
    }

    const { generateAndUploadInvoice } = await import('@/services/invoicing');

    for (const job of jobs) {
      const { data: lockedRows, error: lockErr } = await supabase
        .from('invoice_generation_jobs')
        .update({ status: 'PROCESSING', updated_at: new Date().toISOString() })
        .eq('id', job.id)
        .eq('status', 'PENDING')
        .select('id');

      if (lockErr || !lockedRows || lockedRows.length === 0) continue;

      try {
        await generateAndUploadInvoice(job.booking_id);

        await supabase
          .from('invoice_generation_jobs')
          .update({ status: 'COMPLETED', updated_at: new Date().toISOString() })
          .eq('id', job.id);
      } catch (err: any) {
        console.error(`[generate-invoices] Job ${job.id} failed for booking ${job.booking_id}:`, err);
        await supabase
          .from('invoice_generation_jobs')
          .update({ status: 'FAILED', updated_at: new Date().toISOString() })
          .eq('id', job.id);
      }
    }

    return NextResponse.json({ success: true, processed: jobs.length });
  } catch (err: any) {
    console.error('[CRITICAL_ALERT] generate-invoices crash:', err);
    return NextResponse.json({ error: 'Internal Server Error' }, { status: 500 });
  }
}
