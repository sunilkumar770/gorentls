// src/app/api/csp-report/route.ts
import { NextResponse } from 'next/server';
import { createClient } from '@supabase/supabase-js';

export async function POST(req: Request) {
  try {
    const contentType = req.headers.get('content-type') || '';
    let reportData: any = null;

    if (contentType.includes('application/csp-report') || contentType.includes('application/json')) {
      const body = await req.json();
      reportData = body['csp-report'];
    }

    if (!reportData) {
      return NextResponse.json({ error: 'Invalid CSP report' }, { status: 400 });
    }

    // Initialize Supabase client
    const supabaseUrl = process.env.NEXT_PUBLIC_SUPABASE_URL!;
    const supabaseKey = process.env.SUPABASE_SERVICE_ROLE_KEY;

    if (!supabaseKey) {
      console.warn('[csp-report] SUPABASE_SERVICE_ROLE_KEY is missing. Violation logged to console only:', reportData);
      return NextResponse.json({ success: true });
    }

    const supabase = createClient(supabaseUrl, supabaseKey);

    const { error } = await supabase.from('csp_violations').insert({
      document_uri: reportData['document-uri'],
      referrer: reportData['referrer'],
      blocked_uri: reportData['blocked-uri'],
      violated_directive: reportData['violated-directive'],
      original_policy: reportData['original-policy'],
      disposition: reportData['disposition'],
      status_code: reportData['status-code'] ? Number(reportData['status-code']) : null,
      raw_report: reportData,
    });

    if (error) {
      console.error('[csp-report] Failed to insert violation report into database:', error);
      return NextResponse.json({ error: 'Failed to log report' }, { status: 500 });
    }

    return NextResponse.json({ success: true });
  } catch (err: any) {
    console.error('[csp-report] Unexpected error handling CSP report:', err);
    return NextResponse.json({ error: 'Internal Server Error' }, { status: 500 });
  }
}
