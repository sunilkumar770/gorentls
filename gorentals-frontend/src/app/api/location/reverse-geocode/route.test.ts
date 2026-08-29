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

  it('should aggregate components across multiple Google candidate results when primary result lacks pincode', async () => {
    const originalFetch = global.fetch;
    process.env.GOOGLE_MAPS_SERVER_API_KEY = 'test_mock_api_key';

    global.fetch = vi.fn().mockImplementation((url: string) => {
      if (typeof url === 'string' && url.includes('googleapis.com')) {
        return Promise.resolve({
          ok: true,
          json: () =>
            Promise.resolve({
              status: 'OK',
              results: [
                {
                  formatted_address: 'Outer Ring Road, Gachibowli, Hyderabad, Telangana',
                  place_id: 'place_road_1',
                  geometry: { location_type: 'GEOMETRIC_CENTER' },
                  address_components: [
                    { long_name: 'Gachibowli', types: ['sublocality_level_1'] },
                    { long_name: 'Hyderabad', types: ['locality'] },
                    { long_name: 'Telangana', types: ['administrative_area_level_1'] },
                    { long_name: 'India', types: ['country'] },
                  ],
                },
                {
                  formatted_address: 'Gachibowli Postal Sector, 500032',
                  place_id: 'place_postal_2',
                  geometry: { location_type: 'APPROXIMATE' },
                  address_components: [
                    { long_name: '500032', types: ['postal_code'] },
                  ],
                },
              ],
            }),
        });
      }
      return originalFetch(url);
    });

    try {
      const req = new Request('http://localhost:3000/api/location/reverse-geocode', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({
          lat: 17.4444,
          lng: 78.3489,
          accuracyMeters: 20,
          source: 'geolocation',
        }),
      });

      const res = await POST(req);
      expect(res.status).toBe(200);

      const json = await res.json();
      expect(json.success).toBe(true);
      expect(json.data.locality).toBe('Gachibowli');
      expect(json.data.city).toBe('Hyderabad');
      expect(json.data.postalCode).toBe('500032'); // Extracted from 2nd result candidate!
      expect(json.data.confidence).toBe('high');
    } finally {
      global.fetch = originalFetch;
      delete process.env.GOOGLE_MAPS_SERVER_API_KEY;
    }
  });
});
