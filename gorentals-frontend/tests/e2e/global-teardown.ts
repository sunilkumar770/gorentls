import { getAdminSupabase } from './fixtures/test-data.factory';

export default async function globalTeardown() {
  if (process.env.PLAYWRIGHT_PROD_SMOKE === 'true' || !process.env.SUPABASE_SERVICE_ROLE_KEY) return;
  const admin = getAdminSupabase();

  const { data: leaked } = await admin.from('listings').select('id').ilike('title', '[e2e_%');
  for (const row of leaked ?? []) {
    await admin.from('bookings').delete().eq('listing_id', row.id);
    await admin.from('listing_availability').delete().eq('listing_id', row.id);
    await admin.from('fleet_units').delete().eq('listing_id', row.id);
    await admin.from('listings').delete().eq('id', row.id);
  }
}
