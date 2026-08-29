import { NextResponse } from 'next/server';

export async function POST(req: Request) {
  try {
    const body = await req.json();
    console.error('[CLIENT_ERROR_TELEMETRY]', {
      timestamp: new Date().toISOString(),
      ...body,
    });
    return NextResponse.json({ success: true }, { status: 200 });
  } catch (err: any) {
    console.warn('[CLIENT_ERROR_TELEMETRY] Failed to parse error telemetry body:', err?.message);
    return NextResponse.json({ success: true }, { status: 200 });
  }
}
