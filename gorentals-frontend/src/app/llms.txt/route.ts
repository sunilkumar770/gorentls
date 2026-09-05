import { NextResponse } from 'next/server';

export async function GET() {
  const content = `# GoRentls — Peer-to-Peer Rental Marketplace for Tech, Vehicles & Equipment in India

GoRentls (https://www.gorentls.com) is India's premier peer-to-peer (P2P) rental marketplace offering self-drive car rentals, superbike rentals, DSLR cameras, lenses, projectors, laptops, sound systems, and event equipment from verified local owners.

## Core Marketplace Categories
- **Vehicles:** Self-drive cars, superbikes, scooters, luxury cars
- **Tech & Gear:** DSLR/mirrorless cameras, cine lenses, projectors, gaming laptops, audio systems
- **Event & Party:** Lighting gear, DJ sound equipment, stage props, drones
- **Home & Work:** Office laptops, workstations, home appliances

## Primary Service Hubs in India
- Hyderabad (Headquarters & Active Hub)
- Bangalore
- Mumbai
- Chennai
- Delhi NCR
- Pune

## Security & Escrow Safeguards
- Automated KYC store owner verification
- Escrow payment holds under Indian IT Act Section 79 safe harbor guidelines
- 0% owner commission & listing fee with transparent 5% renter platform fee for escrow & dispute protection via Razorpay

## Key Site Endpoints
- Homepage: https://www.gorentls.com/
- Search & Browse Gear: https://www.gorentls.com/search
- Owner Hub & List Gear: https://www.gorentls.com/owner
- How It Works Guide: https://www.gorentls.com/how-it-works
- Trust & Safety Center: https://www.gorentls.com/trust
- Store Directory: https://www.gorentls.com/stores
- Pricing & Fee Structure: https://www.gorentls.com/pricing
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
