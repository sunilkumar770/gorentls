const { createClient } = require('@supabase/supabase-js');

const supabaseUrl = 'https://snxcehmbwdqrsyxjhene.supabase.co';
const serviceRoleKey = 'eyJhbGciOiJIUzI1NiIsInR5cCI6IkpXVCJ9.eyJpc3MiOiJzdXBhYmFzZSIsInJlZiI6InNueGNlaG1id2RxcnN5eGpoZW5lIiwicm9sZSI6InNlcnZpY2Vfcm9sZSIsImlhdCI6MTc3OTI1ODk3MywiZXhwIjoyMDk0ODM0OTczfQ.oYtpBojo6bClUcVF7S-7coeNwNYMBHuSZDiLgUKwxx8';

const supabase = createClient(supabaseUrl, serviceRoleKey, {
  auth: {
    persistSession: false,
    autoRefreshToken: false
  }
});

async function main() {
  try {
    // 1. Fetch some users from auth.users (requires service_role)
    const { data: { users }, error: authError } = await supabase.auth.admin.listUsers({
      limit: 10
    });
    
    if (authError) {
      console.error('Error fetching auth users:', authError);
    } else {
      console.log('--- AUTH USERS ---');
      users.forEach(u => console.log(`ID: ${u.id} | Email: ${u.email} | Created: ${u.created_at}`));
    }

    // 2. Fetch from user_profiles
    const { data: profiles, error: profileError } = await supabase
      .from('user_profiles')
      .select('*')
      .limit(10);
      
    if (profileError) {
      console.error('Error fetching user_profiles:', profileError);
    } else {
      console.log('--- USER PROFILES ---');
      profiles.forEach(p => console.log(`ID: ${p.id} | FullName: ${p.full_name} | Role: ${p.role} | Type: ${p.user_type}`));
    }

    // 3. Fetch bookings
    const { data: bookings, error: bookingsError } = await supabase
      .from('bookings')
      .select('*')
      .limit(5);

    if (bookingsError) {
      console.error('Error fetching bookings:', bookingsError);
    } else {
      console.log('--- BOOKINGS ---');
      bookings.forEach(b => console.log(`ID: ${b.id} | Listing: ${b.listing_id} | Renter: ${b.renter_id} | Status: ${b.status} | Total: ${b.total_price}`));
    }
  } catch (err) {
    console.error('Unhandled exception:', err);
  }
}

main();
