import { Metadata } from 'next';
import Link from 'next/link';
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

export async function generateMetadata({ params }: { params: Promise<{ category: string; city: string }> }): Promise<Metadata> {
  const { category, city: cityRaw } = await params;
  const cat = CATEGORIES.find(c => c.value === category.toLowerCase())?.label || category;
  const city = cityRaw.charAt(0).toUpperCase() + cityRaw.slice(1);

  const title = `Verified ${cat} Rentals in ${city}`;
  const description = `Rent high-quality ${cat.toLowerCase()} in ${city} from KYC-verified local owners. Secure escrow payments, 100% refundable security deposits, and 24/7 client protection.`;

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
        body: "At GoRentls, safety and transparency are our highest priorities. All bike rentals are guarded by our secure escrow system. When you pay using Razorpay, the rental amount and refundable deposit are held safely in escrow. The funds are only disbursed to the owner after you pick up the vehicle, verify its condition, and start your ride. Additionally, security deposits are refunded at 100% upon undamaged return to ensure premium gear is accessible to students, freelancers, and young tech professionals without financial strain."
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
  cameras: {
    intro: "Unleash your creative potential with professional camera and photography gear rentals in Hyderabad. GoRentls connects filmmakers, wedding photographers, hobbyists, and vloggers with local creators and studios who rent out high-end equipment. Rent mirrorless cameras, lenses, gimbals, sound recorders, and studio lighting without blockading lakhs of rupees in equipment purchases. Whether you are shooting a Tollywood short film in Film Nagar, a destination wedding in Jubilee Hills, or capturing scenic travel vlogs, GoRentls is your local gear studio.",
    sections: [
      {
        title: "Rent Professional DSLRs, Mirrorless & Cinema Cameras locally",
        body: "Hyderabad's creative scene is thriving, centered around film studios, advertising agencies, and wedding photography planners. GoRentls hosts verified listings for leading camera bodies including the Sony A7 IV, Sony FX3, Canon EOS R5, and Lumix GH6. Filmmakers can also find professional cinema rigs, matte boxes, and external monitors. By renting peer-to-peer, you get access to the latest imaging tech at a fraction of commercial studio rental houses."
      },
      {
        title: "Prime and Zoom Lenses for Creative Versatility",
        body: "The right lens makes all the difference in capturing stunning imagery. Our camera category features a rich selection of glass: standard zooms (24-70mm f/2.8), telephotos (70-200mm f/2.8) for candid wedding shots, and ultra-fast prime lenses (50mm f/1.2, 85mm f/1.4) for beautiful bokeh portraits. Renters can also find specialized lenses like macro and ultra-wide optics, matching your shoot's specific requirements."
      },
      {
        title: "KYC Owner Verification & Escrow Damage Protection",
        body: "Expensive photography gear requires strict safety measures. GoRentls guarantees that every owner listing a camera setup has completed detailed identity verification and business checks. To protect renters, security deposits are held in a secure escrow vault. If a dispute arises over minor damage, our dedicated support team mediates the claim within 3 days, relying on pre-handover photos to ensure fair and objective resolutions."
      },
      {
        title: "Handover Inspection & Sensor Check Guidelines",
        body: "When renting high-value cameras and lenses, always inspect the gear at handover. Mount the lens and check for any dust or scratches on the front and rear elements. Power on the camera, check for dead pixels on the LCD screen, and take a test shot to verify sensor cleanliness. Ensure the owner provides essential accessories like lens caps, bags, multiple batteries, a charger, and a memory card. Keep gear protected from moisture and dust during outdoor shoots in Hyderabad."
      }
    ],
    faqs: [
      { q: "Do camera rentals include memory cards and batteries?", a: "Most camera listings include at least one battery and a charger. Memory cards are sometimes excluded for data security reasons, so check the listing details or confirm with the owner." },
      { q: "What happens if a lens gets scratched during my shoot?", a: "Minor wear and tear is expected, but scratches on lens glass or sensor damage must be paid for. The repair cost will be assessed by an authorized service center and settled via the escrow deposit hold." },
      { q: "Can I rent lighting and sound gear as well?", a: "Yes, GoRentls has subcategories for continuous LED lights, speedlights, flash triggers, tripods, DJI wireless mics, and external sound recorders." },
      { q: "Is there a discount for multi-day rentals?", a: "Yes, many owners offer automated discounts for weekly or monthly camera rentals, which are calculated on the booking checkout form." }
    ]
  },
  events: {
    intro: "Organize memorable celebrations with premium event equipment rentals in Hyderabad on GoRentls. Our peer-to-peer marketplace connects event organizers, couples, corporates, and party hosts with verified local owners who rent out professional sound systems, DJ setups, stage lights, projector systems, and wedding decor. Rent premium event gear in Hitec City, Miyapur, Secunderabad, and Begumpet with secure payments and escrow protection, making event management stress-free and highly cost-effective.",
    sections: [
      {
        title: "Event Sound Systems, JBL Speakers, and DJ Gear in Hyderabad",
        body: "Sound is the heartbeat of any gathering. Renting high-quality audio equipment on GoRentls ensures your guests experience crystal-clear sound, whether you are hosting a corporate seminar, a birthday party, or a wedding sangeet. Find premium active speakers (JBL, QSC), subwoofers, mixers, wireless microphones, and full DJ consoles from local event production owners who also offer optional delivery and setup services."
      },
      {
        title: "Stage Lighting, Trussing, and AV Projectors for Any Scale",
        body: "Transform your venue with professional staging and AV equipment. Browse LED par lights, sharpen scanners, haze machines, heavy-duty aluminium trussing, and high-brightness projectors for presentation displays. Renting these assets peer-to-peer eliminates huge markups from corporate event management agencies, giving you direct access to warehouse prices in Hyderabad."
      },
      {
        title: "Secure Escrow Structure for Large Equipment Handovers",
        body: "Event gear often involves significant booking amounts. GoRentls protects both parties by routing all payments through an escrow structure. Your funds are kept safe until the owner delivers and sets up the gear at your venue. If the equipment fails to perform as promised or is not delivered on time, our team mediates a fast refund, giving you peace of mind during crucial event schedules."
      },
      {
        title: "Power Requirements & Setup Guidelines for Venue Handover",
        body: "When renting event equipment, verify the power requirements (single-phase vs. three-phase power) with the owner before delivery. Ensure the venue has stable generator backup to prevent damage to sensitive digital mixers and amplifiers from power fluctuations. Conduct a sound check and testing phase with the owner's technician during setup to ensure all channels, cables, and lights are fully operational."
      }
    ],
    faqs: [
      { q: "Is delivery and setup included in the rental cost?", a: "Delivery policies vary. Some owners offer free delivery and setup for venues within Hyderabad, while others charge an additional transport fee. Please check the listing details or discuss with the owner." },
      { q: "Can I hire a sound engineer or DJ along with the equipment?", a: "Yes, many owners are professional vendors who can provide a technician or DJ for an extra fee. You can coordinate this through the dashboard chat." },
      { q: "What happens if the equipment gets damaged during the party?", a: "The renter is responsible for any physical damage or liquid spills on the equipment during the event. The repair costs will be mediated via GoRentls using the escrow deposit." },
      { q: "What is the cancellation policy for event gear?", a: "Standard cancellations must be done 24 hours before the event. Due to high booking demands on weekends, some owners might have custom rules, which are detailed on the booking checkout page." }
    ]
  },
  electronics: {
    intro: "Stay productive and entertained with premium electronics rentals in Hyderabad. GoRentls connects IT professionals, students, freelancers, and gamers with local owners renting out high-end laptops, Apple MacBooks, desktop monitors, gaming consoles (PlayStation 5, Xbox Series X), and VR headsets. Perfect for software developers working in Cyberabad, design students working on college projects, or gamers looking to test the latest titles before purchasing.",
    sections: [
      {
        title: "High-Performance Workstations & MacBook Rentals in Hitec City",
        body: "Buying a high-end laptop or MacBook can be a massive financial burden for startup developers, freelancers, or students. GoRentls provides a flexible alternative by listing verified laptops, iMacs, and dual-monitor displays from local owners. Whether you need a temporary replacement while your device is at a service center, or require a high-performance machine for 3D rendering and machine learning, we have you covered."
      },
      {
        title: "PlayStation 5, VR Headsets, and Projectors for Weekend Fun",
        body: "Experience premium home entertainment without the permanent price tag. Rent a Sony PlayStation 5 or Xbox Series X bundle with pre-loaded games for an epic weekend gaming night with friends. For movie nights, browse portable smart projectors and home theater soundbars. All devices are fully sanitized and checked for performance before handover."
      },
      {
        title: "Data Privacy, Sanitization, and Security Protocols",
        body: "We understand that digital devices handle sensitive information. GoRentls enforces a strict data privacy protocol. Owners are required to factory reset and sanitize all laptops, tablets, and consoles before handing them over to a new renter. Renters are also advised to log out of all accounts and perform a device wipe before returning the asset, ensuring complete personal data security."
      },
      {
        title: "Hardware Inspection & Functional Checks at Handover",
        body: "When picking up rented electronics, perform a thorough functional check: power on the device, check the battery health status, verify screen touch response, test all USB/HDMI ports, and inspect the keyboard for key response. Make sure the owner provides original charging bricks and cable accessories. Keep devices away from liquids and extreme heat during your rental period."
      }
    ],
    faqs: [
      { q: "Are the laptops pre-loaded with software?", a: "Laptops are generally provided with a clean operating system (Windows or macOS). If you need specific software like Adobe Suite or development IDEs, you can discuss this with the owner prior to booking." },
      { q: "What happens if I accidentally spill water on a rented laptop?", a: "Accidental liquid damage is not covered under standard wear and tear. The repair cost will be evaluated by an authorized service center, and the renter will be liable for repair or replacement costs." },
      { q: "Can I extend my electronics rental mid-booking?", a: "Yes, you can request a booking extension through your renter dashboard. If the device is not booked by another user, the extension will be approved automatically." },
      { q: "Is home delivery available for electronics in Hyderabad?", a: "Many local owners in Madhapur and Gachibowli offer quick doorstep delivery for laptops and consoles. You can select this option during checkout." }
    ]
  }
};

export default async function LocalLandingPage({ params }: Props) {
  const { category, city: cityRaw } = await params;
  const catValue = category.toLowerCase();
  const cityRawLower = cityRaw.toLowerCase();
  const city = cityRaw.charAt(0).toUpperCase() + cityRaw.slice(1);
  const catLabel = CATEGORIES.find(c => c.value === catValue)?.label || catValue;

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
    "name": `GoRentls Hyderabad — Peer-to-Peer ${catLabel} Rentals`,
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
    const cat = category.toLowerCase();
    if (cat === 'events' || cat === 'parties' || cat === 'parties & events' || cat === 'event-equipment') {
      return HYDERABAD_COPY.events;
    }
    // Only return defined copy to prevent irrelevant fallbacks
    return HYDERABAD_COPY[cat] || null;
  }

  return (
    <div className="min-h-screen bg-[var(--bg)] pb-24 pt-20">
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
          <span className="text-xs font-bold text-[var(--primary)] uppercase tracking-widest mb-3 block">PEER-TO-PEER EQUIPMENT RENTALS</span>
          <h1 className="text-4xl md:text-5xl font-display font-black text-[var(--text)] tracking-tight mb-4">
            Premium {catLabel} Rental in {city}
          </h1>
          <p className="text-[var(--text-muted)] text-lg max-w-2xl leading-relaxed font-medium">
            Rent high-quality {catLabel.toLowerCase()} directly from verified local owners in {city}. Skip heavy deposits and enjoy safe escrow protection on every transaction.
          </p>
        </div>
      </section>

      {/* Listings Grid */}
      <ListingGrid
        listings={listings}
        emptyStateDescription={`Be the first to list ${catLabel.toLowerCase()} on GoRentls in ${city} and earn secure payouts.`}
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
                  Guide to renting {catLabel.toLowerCase()} in Hyderabad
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
                  <p className="text-[var(--text-faint)] text-xs font-semibold">Common questions about renting {catLabel.toLowerCase()} in Hyderabad.</p>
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
