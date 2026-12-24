// Candidate regression suite. Run against the existing Next.js handler before patching.
// A database test must separately verify what the RPC actually changes.
import { beforeEach, describe, expect, it, vi } from 'vitest'
import { NextRequest } from 'next/server'
import { GET } from '../src/app/api/cron/expire-bookings/route'

const f = vi.hoisted(() => ({
  auth: vi.fn(), rpc: vi.fn(), from: vi.fn(), admin: vi.fn(),
}))
vi.mock('@/lib/cronAuth', () => ({ verifyCronSecret: f.auth }))
vi.mock('@/lib/supabase-admin', () => ({ getSupabaseAdminClient: f.admin }))
vi.mock('@/utils/dateIST', () => ({ getTodayIST: () => '2026-12-24' }))
const invoke = () => GET(new NextRequest('https://example.invalid/api/cron/expire-bookings'))

describe('expiry must only invoke the approved database operation', () => {
  beforeEach(() => {
    vi.resetAllMocks()
    f.auth.mockReturnValue(true)
    f.admin.mockReturnValue({ rpc: f.rpc, from: f.from })
    f.from.mockImplementation(() => { throw new Error('unexpected direct table access') })
  })
  it('rejects unauthenticated calls before opening a database client', async () => {
    f.auth.mockReturnValue(false)
    expect((await invoke()).status).toBe(401)
    expect(f.admin).not.toHaveBeenCalled()
    expect(f.rpc).not.toHaveBeenCalled()
  })
  for (const scenario of ['error', 'throw', 'null', 'empty', 'malformed']) {
    it('has no fallback write on ' + scenario, async () => {
      if (scenario === 'throw') f.rpc.mockRejectedValueOnce(new Error('synthetic failure'))
      else f.rpc.mockResolvedValueOnce({
        error: scenario === 'error' ? { message: 'synthetic failure' } : null,
        data: scenario === 'empty' ? [] : scenario === 'malformed' ? [{}] : null,
      })
      const res = await invoke()
      expect(f.rpc).toHaveBeenCalledTimes(1)
      expect(f.from).not.toHaveBeenCalled()
      expect(res.status).toBeGreaterThanOrEqual(500)
      expect((await res.json()).success).not.toBe(true)
    })
  }
  for (const [label, payload] of [
    ['negative count', [{ transitioned_count: -1, cleared_blocks_count: 0 }]],
    ['negative cleared count', [{ transitioned_count: 0, cleared_blocks_count: -1 }]],
    ['fractional count', [{ transitioned_count: 1.25, cleared_blocks_count: 0 }]],
    ['unsafe integer', [{ transitioned_count: Number.MAX_SAFE_INTEGER + 1, cleared_blocks_count: 0 }]],
    ['two rows', [{ transitioned_count: 0, cleared_blocks_count: 0 }, { transitioned_count: 1, cleared_blocks_count: 0 }]],
  ] as const) {
    it('rejects invalid RPC summary: ' + label, async () => {
      f.rpc.mockResolvedValueOnce({ error: null, data: payload })
      const res = await invoke()
      expect(f.rpc).toHaveBeenCalledTimes(1)
      expect(f.from).not.toHaveBeenCalled()
      expect(res.status).toBeGreaterThanOrEqual(500)
      expect((await res.json()).success).not.toBe(true)
    })
  }
  it('accepts a valid zero count without attempting direct table cleanup', async () => {
    f.rpc.mockResolvedValueOnce({
      error: null, data: [{ transitioned_count: 0, cleared_blocks_count: 0 }],
    })
    const res = await invoke()
    expect(f.from).not.toHaveBeenCalled()
    expect(res.status).toBe(200)
    expect((await res.json()).success).toBe(true)
  })
})
