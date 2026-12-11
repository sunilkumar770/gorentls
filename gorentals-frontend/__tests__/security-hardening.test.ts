import { describe, it, expect } from 'vitest';
import fs from 'fs';
import path from 'path';

const SRC_ROOT = path.resolve(__dirname, '../src');

describe('Backend Security Sprint Regressions', () => {
  it('middleware.ts restricts prefetch exemption to GET/HEAD non-API routes', () => {
    const src = fs.readFileSync(path.join(SRC_ROOT, 'middleware.ts'), 'utf8');
    expect(src).toContain("(request.method === 'GET' || request.method === 'HEAD')");
    expect(src).toContain("!pathname.startsWith('/api/')");
  });

  it('middleware.ts fails closed (503) on payment kill-switch lookup errors', () => {
    const src = fs.readFileSync(path.join(SRC_ROOT, 'middleware.ts'), 'utf8');
    expect(src).toContain('if (!configRes.ok)');
    expect(src).toContain('Payment service temporarily unavailable');
  });

  it('middleware.ts enforces OWNER/ADMIN/SUPER_ADMIN on /api/owner/*', () => {
    const src = fs.readFileSync(path.join(SRC_ROOT, 'middleware.ts'), 'utf8');
    expect(src).toContain("if (isOwnerApi && role !== 'OWNER' && role !== 'ADMIN' && role !== 'SUPER_ADMIN')");
  });

  it('middleware.ts does not leak x-user-id or x-user-role on outgoing nextResponse.headers', () => {
    const src = fs.readFileSync(path.join(SRC_ROOT, 'middleware.ts'), 'utf8');
    expect(src).not.toContain("nextResponse.headers.set('x-user-id'");
    expect(src).not.toContain("nextResponse.headers.set('x-user-role'");
  });

  it('switch-role/route.ts does not leak HttpOnly token in JSON body', () => {
    const src = fs.readFileSync(path.join(SRC_ROOT, 'app/api/auth/switch-role/route.ts'), 'utf8');
    expect(src).not.toContain('token: token || undefined');
  });

  it('supabase-admin.ts guards against browser execution', () => {
    const src = fs.readFileSync(path.join(SRC_ROOT, 'lib/supabase-admin.ts'), 'utf8');
    expect(src).toContain("if (typeof window !== 'undefined')");
  });

  it('bookings/lock/route.ts clamps lockMinutes server-side between 5 and 15', () => {
    const src = fs.readFileSync(path.join(SRC_ROOT, 'app/api/bookings/lock/route.ts'), 'utf8');
    expect(src).toContain('Math.min(15, Math.max(5,');
  });
});
