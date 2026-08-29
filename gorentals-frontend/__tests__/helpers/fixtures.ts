// gorentals-frontend/__tests__/helpers/fixtures.ts
// Standard fixtures for Tier 1-4 tests

export const TEST_USERS = {
  renter: {
    id: '11111111-1111-4111-a111-111111111111',
    email: 'renter.arjun@example.com',
    fullName: 'Arjun Kumar',
    phone: '+919876543210',
    role: 'RENTER',
    app_metadata: { user_type: 'RENTER' },
  },
  owner: {
    id: '22222222-2222-4222-a222-222222222222',
    email: 'owner.priya@example.com',
    fullName: 'Priya Sharma',
    phone: '+919876543211',
    role: 'OWNER',
    app_metadata: { user_type: 'OWNER' },
  },
  admin: {
    id: '33333333-3333-4333-a333-333333333333',
    email: 'admin.super@gorentals.com',
    fullName: 'Super Administrator',
    phone: '+919876543212',
    role: 'ADMIN',
    app_metadata: { user_type: 'ADMIN' },
  },
};

export const TEST_LISTINGS = {
  camera: {
    id: 'aaaaaaaa-aaaa-4aaa-aaaa-aaaaaaaaaaaa',
    owner_id: TEST_USERS.owner.id,
    title: 'Sony Alpha A7 IV Full-Frame Camera + 24-70mm Lens',
    description: 'Professional grade 33MP full-frame mirrorless camera for rent in Indiranagar, Bangalore.',
    category: 'Cameras',
    city: 'Bangalore',
    price_per_day: 1200,
    security_deposit: 5000,
    advance_percentage: 30,
    is_published: true,
    latitude: 12.9716,
    longitude: 77.5946,
    verified_address: '12th Main Rd, HAL 2nd Stage, Indiranagar, Bengaluru, Karnataka 560038',
  },
  drone: {
    id: 'bbbbbbbb-bbbb-4bbb-bbbb-bbbbbbbbbbbb',
    owner_id: TEST_USERS.owner.id,
    title: 'DJI Mini 3 Pro Drone 4K HDR',
    description: 'Lightweight foldable drone with 4K HDR video and obstacle sensing.',
    category: 'Drones',
    city: 'Bangalore',
    price_per_day: 1800,
    security_deposit: 8000,
    advance_percentage: 30,
    is_published: true,
    latitude: 12.9352,
    longitude: 77.6245,
    verified_address: '80 Feet Rd, 4th Block, Koramangala, Bengaluru, Karnataka 560034',
  },
  draftItem: {
    id: 'cccccccc-cccc-4ccc-cccc-cccccccccccc',
    owner_id: TEST_USERS.owner.id,
    title: 'Unpublished Draft Lens',
    description: 'Work in progress listing draft.',
    category: 'Lenses',
    city: 'Bangalore',
    price_per_day: 800,
    security_deposit: 3000,
    advance_percentage: 30,
    is_published: false,
    latitude: 12.9716,
    longitude: 77.5946,
  },
};

export const TEST_LOCATIONS = {
  bangalore_indiranagar: {
    lat: 12.9784,
    lng: 77.6408,
    locality: 'Indiranagar',
    city: 'Bengaluru',
    state: 'Karnataka',
    postalCode: '560038',
    country: 'India',
  },
  mumbai_bandra: {
    lat: 19.0596,
    lng: 72.8295,
    locality: 'Bandra West',
    city: 'Mumbai',
    state: 'Maharashtra',
    postalCode: '400050',
    country: 'India',
  },
  delhi_cp: {
    lat: 28.6304,
    lng: 77.2177,
    locality: 'Connaught Place',
    city: 'New Delhi',
    state: 'Delhi',
    postalCode: '110001',
    country: 'India',
  },
  out_of_bounds: {
    lat: 51.5074,
    lng: -0.1278, // London, UK
  },
};
