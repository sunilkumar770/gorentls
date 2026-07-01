import { NextRequest, NextResponse } from 'next/server';
import { createClient } from '@supabase/supabase-js';

export async function POST(req: NextRequest) {
  try {
    const body = await req.json();
    const supabase = createClient(
      process.env.NEXT_PUBLIC_SUPABASE_URL!,
      process.env.SUPABASE_SERVICE_ROLE_KEY!
    );
    await supabase.from('csp_violations').insert({
      violated_directive: body['csp-report']?.['violated-directive'],
      blocked_uri: body['csp-report']?.['blocked-uri'],
      document_uri: body['csp-report']?.['document-uri'],
      created_at: new Date().toISOString()
    });
    return NextResponse.json({ ok: true });
  } catch (err: any) {
    console.error('[csp-report] Failed to parse/log CSP report:', err);
    return NextResponse.json({ error: 'Failed to log report' }, { status: 500 });
  }
}
