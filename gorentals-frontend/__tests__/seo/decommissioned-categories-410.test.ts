import { describe, it, expect } from 'vitest';
import { NextRequest } from 'next/server';
import { baseMiddleware } from '@/middleware';

describe('Decommissioned Categories SEO & 410 Gone Interceptor', () => {
  it('returns HTTP 410 Gone for decommissioned category root path /rent/cameras', async () => {
    const req = new NextRequest('http://localhost:3000/rent/cameras');
    const res = await baseMiddleware(req);

    expect(res).toBeDefined();
    expect(res.status).toBe(410);
    expect(res.headers.get('content-type')).toContain('text/html');
    const text = await res.text();
    expect(text).toContain('410 Gone');
    expect(text).toContain('cameras');
  });

  it('returns HTTP 410 Gone for decommissioned category city path /rent/cameras/hyderabad', async () => {
    const req = new NextRequest('http://localhost:3000/rent/cameras/hyderabad');
    const res = await baseMiddleware(req);

    expect(res).toBeDefined();
    expect(res.status).toBe(410);
    const text = await res.text();
    expect(text).toContain('410 Gone');
  });

  it('returns HTTP 410 Gone for all other dead categories: electronics, event-equipment, drones, laptops, furniture', async () => {
    const deadCategories = ['electronics', 'event-equipment', 'drones', 'laptops', 'furniture', 'projectors', 'tents'];
    for (const cat of deadCategories) {
      const req = new NextRequest(`http://localhost:3000/rent/${cat}`);
      const res = await baseMiddleware(req);
      expect(res.status).toBe(410);
    }
  });

  it('redirects search queries for dead categories to active travel vehicles (301 Permanent Redirect)', async () => {
    const req = new NextRequest('http://localhost:3000/search?category=cameras');
    const res = await baseMiddleware(req);

    expect(res).toBeDefined();
    expect(res.status).toBe(301);
    const location = res.headers.get('location');
    expect(location).toContain('/search?category=cars');
  });

  it('does NOT intercept active travel vehicle categories (/rent/cars, /rent/tempo-travellers, /rent/buses)', async () => {
    const activeVehicles = ['cars', 'bikes', 'vans', 'tempo-travellers', 'mini-buses', 'buses'];
    for (const cat of activeVehicles) {
      const req = new NextRequest(`http://localhost:3000/rent/${cat}`);
      const res = await baseMiddleware(req);
      // For non-decommissioned routes, baseMiddleware does not return a 410 response
      expect(res.status).not.toBe(410);
    }
  });
});
