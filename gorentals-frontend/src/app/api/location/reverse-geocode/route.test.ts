import { describe, it, expect, vi, beforeEach } from 'vitest';
import { POST } from './route';

describe('POST /api/location/reverse-geocode Unit Tests', () => {
  beforeEach(() => {
    vi.restoreAllMocks();
  });

  it('should reject invalid coordinates outside valid lat/lng ranges', async () => {
    const req = new Request('http://localhost:3000/api/location/reverse-geocode', {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({ lat: 120, lng: 78.39 }), // Invalid lat > 90
    });

    const res = await POST(req);
    expect(res.status).toBe(400);

    const json = await res.json();
    expect(json.success).toBe(false);
    expect(json.error.code).toBe('INVALID_COORDINATES');
  });

  it('should return normalized payload with confidence and resolutionType for valid coordinates', async () => {
    const req = new Request('http://localhost:3000/api/location/reverse-geocode', {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({
        lat: 17.4483,
        lng: 78.3915,
        accuracyMeters: 15,
        source: 'geolocation',
      }),
    });

    const res = await POST(req);
    expect(res.status).toBe(200);

    const json = await res.json();
    expect(json.success).toBe(true);
    expect(json.data).toBeDefined();
    expect(json.data.lat).toBe(17.4483);
    expect(json.data.lng).toBe(78.3915);
    expect(['high', 'medium', 'low']).toContain(json.data.confidence);
    expect(['exact', 'approximate', 'postal_only', 'coords_only']).toContain(json.data.resolutionType);
    expect(json.requestId).toBeDefined();
  });
});
