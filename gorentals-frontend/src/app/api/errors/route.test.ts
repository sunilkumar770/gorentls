import { describe, it, expect } from 'vitest';
import { POST } from './route';

describe('BUG-FE-04: Client Error Telemetry Route Handler Tests', () => {
  it('should accept valid error telemetry payload and return status 200', async () => {
    const mockRequest = new Request('http://localhost:3000/api/errors', {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({
        message: 'Cannot read properties of undefined',
        url: '/listings/123',
        digest: 'NEXT_RUNTIME_ERROR_456',
        stack: 'Error at Component.render',
      }),
    });

    const response = await POST(mockRequest);
    expect(response.status).toBe(200);

    const json = await response.json();
    expect(json).toEqual({ success: true });
  });

  it('should handle empty or malformed JSON payloads gracefully and return 200', async () => {
    const mockRequest = new Request('http://localhost:3000/api/errors', {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: 'invalid-json-{',
    });

    const response = await POST(mockRequest);
    expect(response.status).toBe(200);

    const json = await response.json();
    expect(json).toEqual({ success: true });
  });
});
