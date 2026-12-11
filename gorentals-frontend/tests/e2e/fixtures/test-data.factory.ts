import { createClient, SupabaseClient } from '@supabase/supabase-js';
import crypto from 'crypto';

export interface SeededListing {
  id: string;
  title: string;
  ownerId: string;
  city: string;
  pricePerDay: number;
  fleetUnitIds: string[];
}

export function getAdminSupabase(): SupabaseClient {
  const url = process.env.NEXT_PUBLIC_SUPABASE_URL;
  const serviceKey = process.env.SUPABASE_SERVICE_ROLE_KEY;
  if (!url || !serviceKey) {
    throw new Error('[E2E Factory] Missing NEXT_PUBLIC_SUPABASE_URL or SUPABASE_SERVICE_ROLE_KEY');
  }
  return createClient(url, serviceKey, {
    auth: { autoRefreshToken: false, persistSession: false },
  });
}

async function findUserIdByEmail(admin: SupabaseClient, email: string): Promise<string | undefined> {
  const target = email.toLowerCase();
  const { data: pubUser } = await admin
    .from('users')
    .select('id')
    .ilike('email', target)
    .maybeSingle();
  if (pubUser?.id) return pubUser.id;

  for (let page = 1; page <= 20; page++) {
    const { data, error } = await admin.auth.admin.listUsers({ page, perPage: 200 });
    if (error) {
      console.warn('[E2E Factory] listUsers error:', error.message);
      break;
    }
    const users = data?.users || [];
    const match = users.find((u) => u.email?.toLowerCase() === target);
    if (match) return match.id;
    if (users.length < 200) break;
  }
  return undefined;
}

export async function ensureTestUser(params: {
  email: string;
  password: string;
  role: 'RENTER' | 'OWNER';
  fullName: string;
  kycApproved?: boolean;
}): Promise<string> {
  const admin = getAdminSupabase();
  let userId = await findUserIdByEmail(admin, params.email);
  if (!userId) {
    const { data, error } = await admin.auth.admin.createUser({
      email: params.email,
      password: params.password,
      email_confirm: true,
      app_metadata: { role: params.role, user_type: params.role },
      user_metadata: { full_name: params.fullName, role: params.role },
    });
    if (error || !data.user) throw new Error(`Failed creating test user ${params.email}: ${error?.message}`);
    userId = data.user.id;
  } else {
    await admin.auth.admin.updateUserById(userId, {
      password: params.password,
      app_metadata: { role: params.role, user_type: params.role },
    });
  }

  const { error: usersErr } = await admin.from('users').upsert(
    {
      id: userId,
      email: params.email,
      full_name: params.fullName,
      user_type: params.role,
      is_active: true,
    },
    { onConflict: 'id' }
  );
  if (usersErr) throw new Error(`Failed upserting users for ${params.email}: ${usersErr.message}`);

  const { error: profileErr } = await admin.from('user_profiles').upsert(
    {
      user_id: userId,
      kyc_status: params.kycApproved ? 'APPROVED' : 'PENDING',
    },
    { onConflict: 'user_id' }
  );
  if (profileErr) throw new Error(`Failed upserting user_profiles for ${params.email}: ${profileErr.message}`);

  if (params.role === 'OWNER' && params.kycApproved) {
    const slug = `e2e-verified-${userId.slice(0, 8)}`;
    const storePayload = {
      owner_user_id: userId,
      store_slug: slug,
      store_display_name: 'E2E Verified Travels',
      legal_entity_name: 'E2E Verified Travels Pvt Ltd',
      entity_type: 'COMPANY',
      tax_status: 'GST_REGULAR_ACTIVE',
      gstin: '36ABCDE1234F1Z5',
      pan_number: null,
      pan_ciphertext: 'e2e_encrypted_pan',
      pan_hash: crypto.createHash('sha256').update('ABCDE1234F').digest('hex'),
      pan_last4: '234F',
      state_code: '36',
      city: 'Hyderabad',
      pincode: '500081',
      inventory_category: 'COMMERCIAL_VEHICLES',
      bank_account_holder_name: 'E2E Verified Travels',
      bank_account_number_masked: 'XXXX1234',
      bank_ifsc_code: 'HDFC0001234',
      onboarding_status: 'APPROVED',
    };
    const { error: storeErr } = await admin
      .from('store_onboarding_profiles')
      .upsert(storePayload, { onConflict: 'store_slug' });
    if (storeErr) throw new Error(`Failed upserting store_onboarding_profiles for ${params.email}: ${storeErr.message}`);
  }

  return userId;
}

let cachedAdminUserClientPromise: Promise<SupabaseClient> | null = null;

async function getAdminUserClient(): Promise<SupabaseClient> {
  if (cachedAdminUserClientPromise) return cachedAdminUserClientPromise;
  cachedAdminUserClientPromise = (async () => {
    const admin = getAdminSupabase();
    const email = process.env.E2E_ADMIN_EMAIL || 'e2e.admin@gorentls.test';
    const password = process.env.E2E_ADMIN_PASSWORD || 'GoRentls#E2E2026!';
    const url = process.env.NEXT_PUBLIC_SUPABASE_URL!;
    const anonKey = process.env.NEXT_PUBLIC_SUPABASE_ANON_KEY!;

    let adminId = await findUserIdByEmail(admin, email);
    if (!adminId) {
      const { data, error } = await admin.auth.admin.createUser({
        email,
        password,
        email_confirm: true,
        app_metadata: { role: 'ADMIN', user_type: 'ADMIN' },
        user_metadata: { full_name: 'E2E Admin', role: 'ADMIN' },
      });
      if (error) {
        adminId = await findUserIdByEmail(admin, email);
        if (!adminId) throw new Error(`Failed creating E2E admin: ${error.message}`);
      } else if (data.user) {
        adminId = data.user.id;
      }
    }

    await admin.from('users').upsert(
      { id: adminId!, email, full_name: 'E2E Admin', user_type: 'ADMIN', is_active: true },
      { onConflict: 'id' }
    );

    const client = createClient(url, anonKey, {
      auth: { autoRefreshToken: false, persistSession: false },
    });
    let { error: signInErr } = await client.auth.signInWithPassword({ email, password });
    if (signInErr) {
      await admin.auth.admin.updateUserById(adminId!, {
        password,
        app_metadata: { role: 'ADMIN', user_type: 'ADMIN' },
      });
      const retry = await client.auth.signInWithPassword({ email, password });
      signInErr = retry.error;
    }
    if (signInErr) {
      cachedAdminUserClientPromise = null;
      throw new Error(`Failed signing in E2E admin: ${signInErr.message}`);
    }
    return client;
  })();
  return cachedAdminUserClientPromise;
}

export async function createSeededVehicleListing(params: {
  ownerId: string;
  runTag?: string;
  title?: string;
  category?: 'cars' | 'bikes' | 'vans' | 'tempo_travellers' | 'mini_buses' | 'buses';
  city?: string;
  pricePerDay?: number;
  depositAmount?: number;
  unitCount?: number;
}): Promise<SeededListing> {
  const admin = getAdminSupabase();
  const tag = params.runTag || `e2e_${crypto.randomBytes(4).toString('hex')}`;
  const title = params.title || `[${tag}] Toyota Innova Crysta 7-Seater`;
  const city = params.city || 'Hyderabad';
  const pricePerDay = params.pricePerDay ?? 3500;
  const unitCount = params.unitCount ?? 2;

  const category = params.category || 'cars';
  const seatsByCategory: Record<string, number> = {
    bikes: 2,
    cars: 7,
    vans: 10,
    tempo_travellers: 17,
    mini_buses: 30,
    buses: 45,
  };
  const seatingCapacity = seatsByCategory[category] ?? 7;
  const driverOption = ['tempo_travellers', 'mini_buses', 'buses'].includes(category)
    ? 'with_driver'
    : category === 'bikes'
      ? 'self_drive'
      : 'both';

  const { data: listing, error } = await admin
    .from('listings')
    .insert({
      owner_id: params.ownerId,
      title,
      description: `Automated E2E test vehicle (${tag}) — AC, commercial permit, clean interior.`,
      category,
      city,
      price_per_day: pricePerDay,
      security_deposit: params.depositAmount ?? 5000,
      status: 'active',
      is_bookable: true,
      is_published: true,
      is_available: true,
      verification_status: 'VERIFIED',
      owner_kyc_eligible: true,
      seating_capacity: seatingCapacity,
      driver_option: driverOption,
      permit_type: 'ALL_INDIA_TOURIST_PERMIT',
      images: ['/assets/images/hero/car.jpg'],
    })
    .select('id')
    .single();

  if (error || !listing) {
    throw new Error(`[E2E Factory] Failed to insert listing: ${error?.message}`);
  }

  const adminUserClient = await getAdminUserClient();
  const fleetUnitIds: string[] = [];
  for (let i = 1; i <= unitCount; i++) {
    const plate = `TS09E2${String(Math.floor(1000 + Math.random() * 8999))}`;
    const { data: unit, error: unitErr } = await adminUserClient
      .from('fleet_units')
      .insert({
        listing_id: listing.id,
        owner_id: params.ownerId,
        unit_label: `Unit #${i} (${tag})`,
        registration_number: plate,
        unit_status: 'ACTIVE',
        verification_status: 'VERIFIED',
      })
      .select('id')
      .single();
    if (unitErr) throw new Error(`[E2E Factory] Failed to insert fleet_unit: ${unitErr.message}`);
    if (unit?.id) fleetUnitIds.push(unit.id);
  }

  return { id: listing.id, title, ownerId: params.ownerId, city, pricePerDay, fleetUnitIds };
}

export async function cleanupListing(listingId: string): Promise<void> {
  const admin = getAdminSupabase();
  await admin.from('bookings').delete().eq('listing_id', listingId);
  await admin.from('listing_availability').delete().eq('listing_id', listingId);
  await admin.from('fleet_units').delete().eq('listing_id', listingId);
  await admin.from('listings').delete().eq('id', listingId);
}

export function buildRazorpaySignature(orderId: string, paymentId: string): string {
  const secret = process.env.RAZORPAY_KEY_SECRET || 'test_secret';
  return crypto.createHmac('sha256', secret).update(`${orderId}|${paymentId}`).digest('hex');
}

export function buildWebhookSignature(rawBody: string): string {
  const secret = process.env.RAZORPAY_WEBHOOK_SECRET || 'test_webhook_secret';
  return crypto.createHmac('sha256', secret).update(rawBody).digest('hex');
}
