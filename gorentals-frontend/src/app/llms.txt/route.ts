import { NextResponse } from 'next/server';

export async function GET() {
  const content = `# GoRentls — Dedicated B2B2C Travel-Vehicle Charter Marketplace in India

GoRentls (https://www.gorentls.com) is India's dedicated commercial travel-vehicle charter marketplace connecting verified fleet operators, tour agencies, and commercial vehicle providers with tourists, corporates, and travel groups. Available in Hyderabad and across major travel circuits.

## Core Travel-Vehicle Categories
- **Cars (4-8 Seats):** Sedans, SUVs, and luxury passenger cars (self-drive with Rent-a-Cab license or with commercial driver).
- **Bikes (1-2 Seats):** Cruiser motorcycles and city commuter two-wheelers for personal transit.
- **Vans (9-11 Seats):** Multi-utility vans and passenger carriers for small family tours and airport transfers.
- **Tempo Travellers (12-26 Seats):** 12-seater, 17-seater, and 26-seater luxury Maharaja tempo travellers with commercial drivers for pilgrimage and outstation tours.
- **Mini Buses (27-35 Seats):** 28 to 35-seater AC coaches for group excursions and corporate tours.
- **Tourist Buses (36-55 Seats):** 36 to 55-seater Volvo and BharatBenz luxury tourist coaches with All India Tourist Permits (AITP).

## Service Hubs in India
- Hyderabad (Headquarters & Active Hub)
- Bengaluru
- Mumbai
- Chennai
- Delhi NCR
- Pune

## Operating & Settlement Architecture
- Direct Agency Counter Settlement (15% online token advance via Razorpay; 85% balance settled directly with operator at counter/dispatch).
- Rigorous regulatory compliance: commercial yellow plates, fitness certificates, All India Tourist Permits, and commercial driver verification.
- 0% operator commission & ₹0 listing fees.

## Key Site Endpoints
- Homepage: https://www.gorentls.com/
- Search & Browse Fleets: https://www.gorentls.com/search
- Fleet Operator Hub & List Fleet: https://www.gorentls.com/owner
- How It Works Guide: https://www.gorentls.com/how-it-works
- Trust & Safety Center: https://www.gorentls.com/trust
- Operator Directory: https://www.gorentls.com/stores
- Pricing & Token Advance: https://www.gorentls.com/pricing
- About GoRentls: https://www.gorentls.com/about
- Help Center: https://www.gorentls.com/help
- Terms of Service: https://www.gorentls.com/terms
- Privacy Policy: https://www.gorentls.com/privacy
`;

  return new NextResponse(content, {
    status: 200,
    headers: {
      'Content-Type': 'text/plain; charset=utf-8',
      'Cache-Control': 'public, max-age=86400, s-maxage=86400, stale-while-revalidate=604800',
    },
  });
}
