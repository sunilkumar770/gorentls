import { Metadata } from 'next';
import Link from 'next/link';
import { notFound } from 'next/navigation';
import { getListings as fetchListings } from '@/services/listings';
import { ListingGrid } from '@/app/(public)/components/ListingGrid';
import { CITIES, CATEGORIES } from '@/constants';
import { MapPin, ShieldCheck, Star, HelpCircle, AlertCircle, Info, Compass } from 'lucide-react';
import { cache } from 'react';
import { supabase } from '@/lib/supabase';

// Wrap listings service query in React cache to deduplicate database queries
const getListings = cache(fetchListings);

interface Props {
  params: Promise<{
    category: string;
    city: string;
  }>;
}

// Generate static params for build-time ISR prerendering - dynamically queried from database
export async function generateStaticParams() {
  try {
    const { data, error } = await supabase
      .from('listings')
      .select('city, category')
      .eq('is_published', true)
      .eq('is_available', true)
      .neq('status', 'draft')
      .neq('status', 'archived')
      .neq('status', 'deleted')
      .neq('is_bookable', false);

    if (error || !data || data.length === 0) {
      // Safe fallback for build time
      return [{ category: 'cars', city: 'hyderabad' }];
    }

    const paramsMap = new Set<string>();
    const params: { category: string; city: string }[] = [];

    for (const item of data) {
      if (!item.city || !item.category) continue;
      const cityLower = item.city.toLowerCase();
      const catLower = item.category.toLowerCase();
      const key = `${catLower}:${cityLower}`;
      
      if (!paramsMap.has(key)) {
        paramsMap.add(key);
        params.push({
          category: catLower,
          city: cityLower,
        });
      }
    }

    // Default Hyderabad fallback if empty
    if (!paramsMap.has('cars:hyderabad')) {
      params.push({ category: 'cars', city: 'hyderabad' });
    }

    return params;
  } catch (err) {
    console.error('[rent/page] Error generating static params:', err);
    return [{ category: 'cars', city: 'hyderabad' }];
  }
}

function formatCategoryCopy(label: string): string {
  return label.toLowerCase().replace(/\bsuvs\b/g, 'SUVs');
}

export async function generateMetadata({ params }: { params: Promise<{ category: string; city: string }> }): Promise<Metadata> {
  const { category, city: cityRaw } = await params;
  const catNormalized = category.toLowerCase().replace(/-/g, '_');
  const matchedCategory = CATEGORIES.find(c => c.value === catNormalized || c.value === category.toLowerCase());
  if (!matchedCategory) {
    return {
      title: 'Category Not Found',
      description: 'The requested rental vehicle category does not exist.',
      robots: { index: false, follow: false }
    };
  }
  const cat = matchedCategory.label;
  const city = cityRaw.charAt(0).toUpperCase() + cityRaw.slice(1);

  const title = `Verified ${cat} Rentals in ${city}`;
  const description = `Rent high-quality ${formatCategoryCopy(cat)} in ${city} from KYC-verified local owners. Secure escrow payments, 100% refundable security deposits, and 24/7 client protection.`;

  // Fetch listings context to evaluate tiered indexability
  const listings = await getListings({
    category: category.toLowerCase(),
    city: city,
  });

  const isCoreCity = ['hyderabad', 'bengaluru', 'mumbai', 'delhi'].includes(cityRaw.toLowerCase());
  const shouldNoIndex = listings.length === 0 && !isCoreCity;

  return {
    title,
    description,
    alternates: {
      canonical: `/rent/${category.toLowerCase()}/${cityRaw.toLowerCase()}`,
    },
    openGraph: {
      title,
      description,
      url: `/rent/${category.toLowerCase()}/${cityRaw.toLowerCase()}`,
    },
    ...(shouldNoIndex ? { robots: { index: false, follow: true } } : {}),
  };
}

// Detailed SEO Copy for Hyderabad
const HYDERABAD_COPY: Record<
  string,
  {
    intro: string;
    sections: { title: string; body: string }[];
    faqs: { q: string; a: string }[];
  }
> = {
  bikes: {
    intro: "Navigating the bustling streets of Cyberabad, Gachibowli, and Madhapur has never been easier. GoRentls provides a premium peer-to-peer bike rental platform in Hyderabad, connecting you with verified local two-wheeler owners. Skip the massive capital commitment of buying a new vehicle or dealing with surge prices on daily cabs. Whether you need a fuel-efficient scooter for your daily IT corridor commute, a Royal Enfield for a weekend road trip to Ananthagiri Hills, or a high-performance sports bike for city cruising, our marketplace lists verified rides nearby with 100% refundable security deposits held in secure escrow.",
    sections: [
      {
        title: "Two-Wheeler Rentals Across Hyderabad's IT & Commercial Hubs",
        body: "Hyderabad's growth as a major technological hub has increased traffic congestion along major routes like the Outer Ring Road (ORR), Hitec City Road, and Gachibowli-Miyapur road. Renting a bike or scooter gives you the agility to cut through peak-hour commutes, saving hours every week. GoRentls listings cover active neighbor clusters including Kondapur, Madhapur, Kukatpally, Banjara Hills, and Begumpet. By renting directly from owners in your neighborhood, you get flexible pickup times and rates that are up to 40% cheaper than traditional commercial fleets."
      },
      {
        title: "Royal Enfields, Commuters, and Scooters for Every Occasion",
        body: "Our bike rental category cater to diverse riding needs. Daily commuters can find reliable, high-mileage scooters like the Honda Activa or Suzuki Access, perfect for grocery runs, office travel, and maneuvering through markets. For motorcycle enthusiasts, the platform features legendary cruisers like the Royal Enfield Classic 350 and Bullet, ideal for long-distance cruising or heritage rides to Golconda Fort and Charminar. Weekend adventurers can rent sports bikes like the KTM Duke or Yamaha R15 to experience riding thrills outside the city limits."
      },
      {
        title: "100% Refundable Security Deposit & Razorpay Escrow Protection",
        body: "At GoRentls, safety and transparency are our highest priorities. All bike rentals are guarded by our secure escrow system. When you pay using Razorpay, the rental amount and refundable deposit are held safely in escrow. The funds are only disbursed to the owner after you pick up the vehicle, verify its condition, and start your ride. Additionally, security deposits are refunded at 100% upon undamaged return to ensure premium vehicles are accessible to students, freelancers, and young tech professionals without financial strain."
      },
      {
        title: "Handover Guidelines & Essential Legal Compliance",
        body: "Before you ride off on your rented bike in Hyderabad, always carry a valid Indian Driving License (DL) for two-wheelers. During the handover, perform a thorough walk-around inspection with the owner. We advise taking clear, high-resolution photos and a short video of the vehicle's body, tyres, indicators, and odometer. Ensure the owner provides the registration certificate (RC) copy, active insurance papers, and a valid Pollution Under Control (PUC) certificate. Wearing a helmet is mandatory under Telangana traffic regulations, and we request both owners and renters to prioritize safety."
      }
    ],
    faqs: [
      { q: "What documents are required to rent a bike in Hyderabad?", a: "You need a valid Indian two-wheeler Driving License and a government-issued ID (like Aadhaar or PAN card). Owners will verify your original documents at the time of handover." },
      { q: "Is fuel included in the bike rental cost?", a: "No, fuel is not included. The bike is usually handed over with a basic amount of fuel, and you are expected to return it with the same level or pay the difference directly to the owner." },
      { q: "What happens in case of an accidental breakdown?", a: "In case of a mechanical breakdown, contact the owner immediately through the GoRentls chat dashboard. If it's a minor repair, you can fix it locally after consulting the owner. For major incidents, GoRentls support will help mediate the dispute." },
      { q: "Is there a limit on daily kilometers?", a: "Each owner sets their own daily kilometer limit, which is clearly displayed on the listing page. Extra usage beyond the limit is charged at a flat rate per kilometer as defined by the owner." }
    ]
  },
  cars: {
    intro: "Experience the convenience and freedom of self-drive car rentals in Hyderabad with GoRentls. Our peer-to-peer marketplace connects you with local car owners across Telangana, offering a diverse fleet of verified hatchbacks, premium SUVs, and luxury sedans. Whether you need a compact car for navigating narrow alleys in Secunderabad, an SUV like the Mahindra Thar or Hyundai Creta for a family trip to Srisailam, or a premium sedan for a business meetup in Hitec City, GoRentls makes renting simple, secure, and highly affordable.",
    sections: [
      {
        title: "Self-Drive Car Freedom vs. Chauffeur Cabs in Hyderabad",
        body: "Choosing a self-drive car rental gives you complete control over your schedule, route, and privacy. Unlike taxi booking apps, you don't have to worry about driver cancellations, surge pricing, or hidden route fees. Renting a car on GoRentls is perfect for airport transfers to Shamshabad (RGIA), outstation family vacations, weekend road trips, or attending family gatherings in Jubilee Hills and Banjara Hills. You get to drive a well-maintained vehicle of your choice, paying only for the duration you need."
      },
      {
        title: "From Hatchbacks to Luxury SUVs: The Hyderabad Fleet",
        body: "Our community of local owners lists vehicles for every budget and group size. Rent compact hatchbacks like the Maruti Swift or Hyundai i10 for fuel-efficient city travel. For family outings or rough terrains, choose robust SUVs like the Mahindra XUV700, Scorpio-N, or Tata Safari, which offer spacious seating and premium safety features. Need to make an impression? Explore luxury sedans and premium cruisers available at fractional costs compared to commercial rental companies."
      },
      {
        title: "Escrow-Protected Transactions & Transparent Pricing",
        body: "To keep our marketplace secure, all transactions are processed through a central escrow system. Your payment is held securely when you book, protecting you from sudden cancellations by the owner. The rental amount is released only after you inspect the car and confirm key parameters like cleanliness, tyre pressure, and fuel levels. With transparent pricing, what you see is what you pay—no surprise service fees or hidden overhead charges."
      },
      {
        title: "Driving Permits, FASTags, and Return Checklist",
        body: "To rent a self-drive car in Hyderabad, you must possess a valid LMV (Light Motor Vehicle) Driving License and be at least 21 years of age. All rented cars come equipped with FASTag for automatic toll payments across national highways, and toll charges are settled directly with the owner upon return. At handover, verify the spare tyre, tools, and registration papers. Take photos of the fuel gauge and all sides of the car to prevent any dispute regarding minor scratches."
      }
    ],
    faqs: [
      { q: "Can I take the rental car outside Hyderabad?", a: "Yes, you can drive the car anywhere within India. However, state border taxes and permits (if crossing Telangana borders) must be paid by the renter." },
      { q: "How is fuel managed for self-drive car rentals?", a: "Cars are usually handed over with a full or partial tank. You must return the car with the same level of fuel. If returned with less fuel, the owner will deduct the difference from your deposit hold." },
      { q: "Is third-party insurance included?", a: "Yes, all cars listed on GoRentls must have active comprehensive insurance covering third-party liabilities as per Indian laws." },
      { q: "What is the speed limit policy?", a: "Renters must adhere to local speed limits set by the Hyderabad Traffic Police (typically 60-80 km/h in the city and 100-120 km/h on highways). Violations can lead to penalties from the owner." }
    ]
  },
  vans: {
    intro: "Plan comfortable group travel and corporate outings in Hyderabad with verified van rentals on GoRentls. Connect directly with licensed travel agencies and fleet operators providing 9 to 11-seater commercial passenger vans (Force Urbania, Tata Winger, Toyota HiAce). Whether for Rajiv Gandhi International Airport transfers, family pilgrimage tours to Tirupati and Srisailam, or team retreats, rent verified commercial vans with professional drivers or self-drive options.",
    sections: [
      {
        title: "9–11 Seater Executive Vans for Corporate & Family Travel",
        body: "Group travel requires passenger comfort and ample luggage space. Our fleet partners in Hyderabad offer modern 9-seater, 10-seater, and 11-seater commercial vans like the Tata Winger and Force Urbania. Equipped with captain seats, individual AC vents, and high-roof headroom, these vans keep your entire family or corporate team relaxed throughout outstation trips across Telangana and Andhra Pradesh."
      },
      {
        title: "Commercial Permits, Fitness, and Insurance Verification",
        body: "Commercial passenger safety is paramount. Every van listed on GoRentls has verified yellow-plate commercial registration, active commercial passenger insurance, valid fitness certificate, and applicable Contract Carriage or All India Tourist Permits. Our verification team audits registration documents before any listing is published, giving you complete legal compliance."
      },
      {
        title: "Transparent Daily Km Limits & Extra Km Billing",
        body: "Know your exact costs upfront with clear daily kilometer limits and transparent extra-km rates set by fleet owners. Long-distance tour packages clearly state driver bata, fuel inclusions or exclusions, and daily allowances so corporate planners and tourists face zero unexpected bills upon return."
      },
      {
        title: "Handover Inspection & Odometer Logging Checklist",
        body: "At pickup, verify the vehicle's odometer reading, tyre condition, emergency exit operation, and fire extinguisher readiness alongside the fleet representative. Inspect AC cooling performance and record pre-departure photos directly in your booking dashboard for escrow protection."
      }
    ],
    faqs: [
      { q: "Can I drive a rental van myself or does it come with a driver?", a: "Vans are available with professional commercial drivers or as self-drive for qualified commercial badge holders, depending on owner terms and vehicle classification." },
      { q: "Are interstate border taxes included for trips outside Telangana?", a: "No, interstate passenger taxes and national highway toll charges (FASTag) are paid by the renter based on actual route usage." },
      { q: "How much luggage can an 11-seater van accommodate?", a: "Most 9-11 seater executive vans have dedicated rear luggage space or rooftop carriers capable of holding 6-8 large suitcases plus cabin bags." },
      { q: "What is the cancellation timeline for van bookings?", a: "Cancellations made 48 hours or more before scheduled pickup receive a 100% rental refund minus standard processing fees." }
    ]
  },
  tempo_travellers: {
    intro: "Rent 12 to 26-seater commercial tempo travellers in Hyderabad for weddings, outstation tours, corporate team outings, and pilgrimages on GoRentls. Verified fleet operators provide Force Traveller 12-seater, 17-seater, and 26-seater variants equipped with pushback seats, dual AC, and experienced commercial drivers holding valid PSV badges.",
    sections: [
      {
        title: "12, 17, and 26-Seater Force Tempo Travellers for Group Charters",
        body: "From 12-seater executive traveller charters for family weddings in Shamshabad to 26-seater group excursions to Araku Valley or Goa, our platform connects you with the largest fleet of Force Travellers in Hyderabad. Enjoy pushback luxury seating, powerful dual-zone air conditioning, and LED entertainment systems tailored for long highway journeys."
      },
      {
        title: "Strict With-Driver Commercial Standard & PSV Badges",
        body: "Under passenger vehicle safety regulations, tempo travellers on GoRentls are operated exclusively with professional commercial chauffeurs holding verified commercial driving licenses, Public Service Vehicle (PSV) badges, and proven highway route experience across South India."
      },
      {
        title: "All-India Tourist Permits (AITP) & Interstate Border Crossings",
        body: "Planning an interstate tour from Hyderabad to Karnataka, Tamil Nadu, or Maharashtra? All our partner tempo travellers carry valid All India Tourist Permits (AITP) and up-to-date speed governors, ensuring smooth checkpost transitions at state border crossings."
      },
      {
        title: "Luggage Carrier, AC Performance & Safety Amenities",
        body: "Group journeys involve heavy luggage. Partner tempo travellers feature spacious rooftop carriers with weatherproof tarpaulin covers, onboard first-aid kits, and compliant GPS emergency tracking devices as required by transport authorities."
      }
    ],
    faqs: [
      { q: "Why are tempo travellers only available with a driver?", a: "Heavy passenger vehicles carrying 12+ passengers require specialized commercial driving credentials (PSV badge) and experienced highway drivers for passenger safety." },
      { q: "How is driver allowance (driver bata) calculated?", a: "Driver bata covers food and accommodation for outstation journeys, typically billed as a fixed daily allowance clearly displayed on the checkout quote." },
      { q: "Can we request late-night travel or early morning departure?", a: "Yes, you can schedule departures at any hour. For continuous overnight driving, ensure the itinerary includes mandatory driver rest intervals." },
      { q: "Are music systems and mobile charging ports available onboard?", a: "Yes, most luxury tempo travellers feature individual USB charging points for each passenger row and Bluetooth audio systems." }
    ]
  },
  mini_buses: {
    intro: "Book 27 to 35-seater luxury mini buses in Hyderabad for corporate offsites, wedding guest transportation, school excursions, and tourist charters on GoRentls. Connect directly with registered transport agencies providing commercial mini buses with professional chauffeurs, air conditioning, and full commercial passenger insurance.",
    sections: [
      {
        title: "27–35 Seater Commercial Mini Buses (Swaraj Mazda, Eicher, Tata)",
        body: "Ideal for mid-sized corporate delegations, university tours, and wedding parties commuting between banquet venues and hotels across Hyderabad. Choose from 27-seater, 32-seater, and 35-seater AC and Non-AC configurations with wide gangways and ergonomic high-back seating."
      },
      {
        title: "Transport Agency Compliance, Fitness & Safety Audits",
        body: "Every mini bus operator on GoRentls is a registered commercial transport enterprise. Vehicles undergo mandatory fitness inspections, carry comprehensive commercial passenger liability insurance, and feature working emergency exits and fire safety equipment."
      },
      {
        title: "Chauffeur-Driven Transport Policy for Passenger Safety",
        body: "Mini buses operate strictly with verified heavy-vehicle chauffeurs. Drivers are vetted for police verification, commercial licensing, and route familiarity across Telangana and neighboring southern states."
      },
      {
        title: "Event & Wedding Fleet Logistics Across Hyderabad",
        body: "Coordinate multi-vehicle fleets for large events in Gachibowli, Kompally, and Uppal. Fleet managers assist with route staging, hotel-to-venue shuttle schedules, and airport group arrivals with synchronized dispatch."
      }
    ],
    faqs: [
      { q: "What is the minimum booking duration for a mini bus?", a: "Mini buses can be chartered for full-day city packages (8 hours / 80 km) or multi-day outstation tour packages." },
      { q: "Are parking fees and highway toll taxes included?", a: "Parking fees at venues and FASTag toll deductions are paid by the client or billed on actual receipts at the end of the charter." },
      { q: "Can we customize the pickup and drop itinerary?", a: "Yes, you can share a detailed multi-stop itinerary with the operator through the booking dashboard prior to departure." },
      { q: "How far in advance should we book for wedding season?", a: "During peak wedding months (November to February), we recommend booking at least 2–3 weeks in advance to guarantee vehicle availability." }
    ]
  },
  buses: {
    intro: "Charter 36 to 60-seater luxury commercial buses and coaches in Hyderabad for large corporate events, wedding guest transit, and interstate tourism on GoRentls. Verified commercial fleet operators offer BharatBenz, Volvo, Scania, and Tata luxury coaches with experienced commercial drivers and valid national transport permits.",
    sections: [
      {
        title: "36–60 Seater Luxury Coaches (BharatBenz, Volvo, Multi-Axle)",
        body: "For large enterprise conferences, corporate conventions at HITEX, and massive wedding guest contingents, charter premium 36-seater, 45-seater, and 55-seater air-conditioned luxury coaches. Features include reclining pushback seats, air suspension for smooth highway cruising, and panoramic tinted windows."
      },
      {
        title: "National Tourist Permits & Commercial Heavy Passenger Verification",
        body: "All chartered coaches operate with valid All India Tourist Permits (AITP), up-to-date fitness certificates from regional transport authorities, and AIS-140 compliant GPS vehicle tracking devices with SOS distress buttons."
      },
      {
        title: "Strict Chauffeur-Driven Operations for Heavy Passenger Vehicles",
        body: "Operating a 50+ passenger coach demands seasoned heavy transport drivers. Our bus operators provide two commercial drivers for overnight or long-distance journeys exceeding 500 km to guarantee driver vigilance and passenger safety."
      },
      {
        title: "Large Under-Floor Luggage Bays & Highway Comfort Amenities",
        body: "Multi-axle and luxury coaches feature expansive under-floor luggage compartments holding 50+ suitcases, onboard public address systems for tour guides, individual reading lights, and comfortable reading airflow controls."
      }
    ],
    faqs: [
      { q: "Is two-driver operation provided for long outstation bus charters?", a: "Yes, for journeys over 500 km or continuous overnight travel, commercial regulations require two experienced heavy-vehicle drivers." },
      { q: "Are sleeper berths available on charter buses?", a: "Yes, operators offer both semi-sleeper pushback and AC sleeper configurations depending on your outstation route requirements." },
      { q: "How are interstate permit taxes settled for outstation travel?", a: "Interstate passenger taxes are calculated based on the destination state rules and paid online by the operator, billed transparently to the renter." },
      { q: "What safety equipment is present on commercial charter buses?", a: "Every bus includes emergency hammer exit tools, front and rear emergency exits, fire extinguishers, and speed governors capped at statutory highway limits." }
    ]
  }
};

export default async function LocalLandingPage({ params }: Props) {
  const { category, city: cityRaw } = await params;
  const catValue = category.toLowerCase().replace(/-/g, '_');
  const matchedCategory = CATEGORIES.find(c => c.value === catValue || c.value === category.toLowerCase());
  if (!matchedCategory) {
    notFound();
  }
  const cityRawLower = cityRaw.toLowerCase();
  const city = cityRaw.charAt(0).toUpperCase() + cityRaw.slice(1);
  const catLabel = matchedCategory.label;

  // Fetch listings matching the city and category
  const rawListings = await getListings({
    category: catValue,
    city: city,
  });

  // Map database listings to ListingGrid compatible items
  const listings = rawListings.map(item => {
    const imagesArr = item.listing_images?.map(i => i.image_url) || [];
    return {
      id: item.id,
      title: item.title,
      images: imagesArr,
      pricePerDay: item.price_per_day,
      location: item.location || undefined,
      category: item.category || undefined,
      condition: item.condition || undefined,
      owner: item.owner
        ? {
            fullName: item.owner.fullName,
            isVerified: item.owner.kycStatus === 'APPROVED',
          }
        : undefined,
    };
  });

  const baseUrl = 'https://www.gorentls.com';
  const canonicalUrl = `${baseUrl}/rent/${catValue}/${cityRawLower}`;

  // ── JSON-LD Schemas ───────────────────────────────────────────
  const breadcrumbSchema = {
    "@context": "https://schema.org",
    "@type": "BreadcrumbList",
    "itemListElement": [
      {
        "@type": "ListItem",
        "position": 1,
        "name": "Home",
        "item": baseUrl,
      },
      {
        "@type": "ListItem",
        "position": 2,
        "name": catLabel,
        "item": `${baseUrl}/rent/${catValue}`,
      },
      {
        "@type": "ListItem",
        "position": 3,
        "name": city,
        "item": canonicalUrl,
      },
    ],
  };

  const localBusinessSchema = cityRawLower === 'hyderabad' ? {
    "@context": "https://schema.org",
    "@type": "LocalBusiness",
    "name": `GoRentls Hyderabad — Verified ${catLabel} Fleet Rentals`,
    "image": listings[0]?.images?.[0] || `${baseUrl}/logo.png`,
    "@id": `${canonicalUrl}#localbusiness`,
    "url": canonicalUrl,
    "telephone": "+914040000000",
    "priceRange": "₹₹",
    "address": {
      "@type": "PostalAddress",
      "streetAddress": "3rd Floor, Workafella, Hitec City, Madhapur",
      "addressLocality": "Hyderabad",
      "addressRegion": "Telangana",
      "postalCode": "500081",
      "addressCountry": "IN"
    },
    "geo": {
      "@type": "GeoCoordinates",
      "latitude": 17.4483,
      "longitude": 78.3741
    },
    "openingHoursSpecification": {
      "@type": "OpeningHoursSpecification",
      "dayOfWeek": [
        "Monday",
        "Tuesday",
        "Wednesday",
        "Thursday",
        "Friday",
        "Saturday"
      ],
      "opens": "09:00",
      "closes": "18:00"
    }
  } : null;

  // Retrieve custom copy if city is Hyderabad, else fallback to dynamic text
  const seoData = cityRawLower === 'hyderabad' ? HYPAD_COPY_RESOLVER(catValue) : null;

  // Generate dynamic FAQPage schema from custom SEO Copy
  const faqSchema = seoData?.faqs ? {
    "@context": "https://schema.org",
    "@type": "FAQPage",
    "mainEntity": seoData.faqs.map(faq => ({
      "@type": "Question",
      "name": faq.q,
      "acceptedAnswer": {
        "@type": "Answer",
        "text": faq.a
      }
    }))
  } : null;

  // Generate dynamic ItemList schema representing listing items
  const itemListSchema = listings.length > 0 ? {
    "@context": "https://schema.org",
    "@type": "ItemList",
    "itemListElement": listings.map((item, idx) => ({
      "@type": "ListItem",
      "position": idx + 1,
      "url": `${baseUrl}/listings/${item.id}`,
      "name": item.title
    }))
  } : null;

  function HYPAD_COPY_RESOLVER(category: string) {
    const cat = category.toLowerCase().replace(/-/g, '_');
    return HYDERABAD_COPY[cat] || null;
  }

  return (
    <div className="min-h-screen bg-[var(--bg)] pb-24 pt-4">
      <script
        type="application/ld+json"
        dangerouslySetInnerHTML={{ __html: JSON.stringify(breadcrumbSchema).replace(/</g, '\\u003c') }}
      />
      {localBusinessSchema && (
        <script
          type="application/ld+json"
          dangerouslySetInnerHTML={{ __html: JSON.stringify(localBusinessSchema).replace(/</g, '\\u003c') }}
        />
      )}
      {faqSchema && (
        <script
          type="application/ld+json"
          dangerouslySetInnerHTML={{ __html: JSON.stringify(faqSchema).replace(/</g, '\\u003c') }}
        />
      )}
      {itemListSchema && (
        <script
          type="application/ld+json"
          dangerouslySetInnerHTML={{ __html: JSON.stringify(itemListSchema).replace(/</g, '\\u003c') }}
        />
      )}

      {/* Breadcrumb Header */}
      <div className="bg-[var(--bg-card)] py-4 px-4 sm:px-6 lg:px-8 border-b border-[var(--border)]">
        <div className="max-w-7xl mx-auto flex items-center gap-3 text-xs font-semibold uppercase tracking-wider text-[var(--text-muted)]">
          <Link href="/" className="hover:text-[var(--primary)] transition-colors">Home</Link>
          <span>/</span>
          <Link href={`/rent/${catValue}`} className="hover:text-[var(--primary)] transition-colors">{catLabel}</Link>
          <span>/</span>
          <span className="text-[var(--text)] font-bold">{city}</span>
        </div>
      </div>

      {/* Localized Banner Header */}
      <section className="bg-[var(--bg-card)] py-14 px-4 sm:px-6 lg:px-8 border-b border-[var(--border)] shadow-sm mb-12">
        <div className="max-w-7xl mx-auto text-center sm:text-left">
          <span className="text-xs font-bold text-[var(--primary)] uppercase tracking-widest mb-3 block">COMMERCIAL TRAVEL VEHICLE RENTALS</span>
          <h1 className="text-4xl md:text-5xl font-display font-black text-[var(--text)] tracking-tight mb-4">
            Premium {catLabel} Rental in {city}
          </h1>
          <p className="text-[var(--text-muted)] text-lg max-w-2xl leading-relaxed font-medium">
            Rent verified {formatCategoryCopy(catLabel)} directly from registered travel agencies and fleet operators in {city}. Enjoy transparent pricing, commercial permits, and safe escrow protection on every charter.
          </p>
        </div>
      </section>

      {/* Listings Grid */}
      <ListingGrid
        listings={listings}
        emptyStateDescription={`Be the first to list ${formatCategoryCopy(catLabel)} on GoRentls in ${city} and earn secure payouts.`}
      />

      {/* Deep Localized SEO Content: Render only for Hyderabad */}
      {seoData && (
        <section className="max-w-7xl mx-auto px-4 sm:px-6 lg:px-8 mt-16 border-t border-[var(--border)] pt-16">
          <div className="grid grid-cols-1 lg:grid-cols-12 gap-12">
            
            {/* Left Copy Panel (1000+ words) */}
            <div className="lg:col-span-8 space-y-10">
              <div className="space-y-4">
                <div className="inline-flex items-center gap-2 px-3 py-1 bg-[var(--primary-light)] text-[var(--primary)] text-xs font-extrabold rounded-full uppercase tracking-wider">
                  <Compass className="w-3.5 h-3.5" /> Local Hyderabad Guide
                </div>
                <h2 className="text-3xl font-display font-bold text-[var(--text)]">
                  Guide to renting {formatCategoryCopy(catLabel)} in Hyderabad
                </h2>
                <p className="text-[var(--text-muted)] leading-relaxed text-base font-medium">
                  {seoData.intro}
                </p>
              </div>

              {/* Sections list */}
              <div className="space-y-8">
                {seoData.sections.map((sec: { title: string; body: string }, idx: number) => (
                  <div key={idx} className="bg-[var(--bg-card)] rounded-[var(--r-xl)] border border-[var(--border)] p-6 md:p-8 space-y-3">
                    <h3 className="text-lg font-display font-bold text-[var(--text)] flex items-center gap-2.5">
                      <Info className="w-4 h-4 text-[var(--primary)]" />
                      {sec.title}
                    </h3>
                    <p className="text-[var(--text-muted)] leading-relaxed text-sm">
                      {sec.body}
                    </p>
                  </div>
                ))}
              </div>
            </div>

            {/* Right Panel FAQ Accordion */}
            <div className="lg:col-span-4 space-y-6">
              <div className="bg-[var(--bg-card)] rounded-[var(--r-xl)] border border-[var(--border)] p-6 sticky top-24 space-y-6">
                <div>
                  <h3 className="text-xl font-display font-bold text-[var(--text)] mb-1 flex items-center gap-2">
                    <HelpCircle className="w-5 h-5 text-[var(--primary)]" /> FAQ Desk
                  </h3>
                  <p className="text-[var(--text-faint)] text-xs font-semibold">Common questions about renting {formatCategoryCopy(catLabel)} in Hyderabad.</p>
                </div>
                
                <div className="space-y-4 divide-y divide-[var(--border)]">
                  {seoData.faqs.map((faq: { q: string; a: string }, idx: number) => (
                    <div key={idx} className="pt-4 first:pt-0 space-y-2">
                      <h4 className="text-sm font-bold text-[var(--text)] leading-snug">
                        {faq.q}
                      </h4>
                      <p className="text-[var(--text-muted)] text-xs leading-relaxed">
                        {faq.a}
                      </p>
                    </div>
                  ))}
                </div>

                <div className="p-4 rounded-[var(--r-md)] bg-[var(--primary-light)] border border-[var(--primary)]/10 text-xs text-[var(--text-muted)] flex gap-2">
                  <AlertCircle className="w-4 h-4 text-[var(--primary)] shrink-0 mt-0.5" />
                  <span>
                    Need custom mediation or bulk booking arrangements for corporate events? Reach out to us at <a href="mailto:support@gorentls.com" className="text-[var(--primary)] font-bold hover:underline">support@gorentls.com</a>.
                  </span>
                </div>
              </div>
            </div>

          </div>
        </section>
      )}
    </div>
  );
}
