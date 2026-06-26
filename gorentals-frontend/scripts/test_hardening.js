const fs = require('fs');
const path = require('path');
const { createClient } = require('@supabase/supabase-js');

const absoluteEnvPath = path.join(__dirname, '..', '.env.production.local');

console.log('Reading environment from:', absoluteEnvPath);
if (!fs.existsSync(absoluteEnvPath)) {
  console.error('Environment file not found!');
  process.exit(1);
}

const envContent = fs.readFileSync(absoluteEnvPath, 'utf8');
const env = {};
envContent.split('\n').forEach(line => {
  const match = line.match(/^\s*([\w.-]+)\s*=\s*(.*)?\s*$/);
  if (match) {
    const key = match[1];
    let value = match[2] || '';
    if (value.length > 0 && value.charAt(0) === '"' && value.charAt(value.length - 1) === '"') {
      value = value.substring(1, value.length - 1);
    }
    env[key] = value;
  }
});

const supabaseUrl = env['NEXT_PUBLIC_SUPABASE_URL'];
const anonKey = env['NEXT_PUBLIC_SUPABASE_ANON_KEY'];
const serviceRoleKey = env['SUPABASE_SERVICE_ROLE_KEY'];

if (!supabaseUrl || !anonKey || !serviceRoleKey) {
  console.error('Missing key environment variables in .env.production.local!');
  process.exit(1);
}

console.log('Supabase URL:', supabaseUrl);

const anonClient = createClient(supabaseUrl, anonKey, { auth: { persistSession: false } });
const serviceClient = createClient(supabaseUrl, serviceRoleKey, { auth: { persistSession: false } });

async function runTests() {
  let passed = true;

  console.log('\n--- 1. Testing confirm_payment_and_booking revoke execute ---');
  try {
    const { data, error } = await anonClient.rpc('confirm_payment_and_booking', {
      p_booking_id: '00000000-0000-0000-0000-000000000000',
      p_payment_id: 'test',
      p_razorpay_order_id: 'test',
      p_amount: 100,
      p_payment_kind: 'test',
      p_escrow_status: 'HELD',
      p_payment_status: 'test',
      p_status: 'test',
      p_booking_status: 'test'
    });
    
    if (error) {
      console.log('Anon call returned error code:', error.code, 'message:', error.message);
      if (error.message.includes('permission denied') || error.code === '42501') {
        console.log('✅ Anon call correctly returned permission denied!');
      } else {
        console.error('❌ Anon call failed with unexpected error:', error);
        passed = false;
      }
    } else {
      console.error('❌ Anon call succeeded! Should be forbidden.');
      passed = false;
    }
  } catch (err) {
    console.error('❌ Anon call exception:', err);
    passed = false;
  }

  // Attempt with service client
  try {
    const { data, error } = await serviceClient.rpc('confirm_payment_and_booking', {
      p_booking_id: '00000000-0000-0000-0000-000000000000',
      p_payment_id: 'test',
      p_razorpay_order_id: 'test',
      p_amount: 100,
      p_payment_kind: 'test',
      p_escrow_status: 'HELD',
      p_payment_status: 'test',
      p_status: 'test',
      p_booking_status: 'test'
    });
    
    if (error) {
      console.log('Service role call returned error code:', error.code, 'message:', error.message);
      if (error.code === '42501' || error.message.includes('permission denied')) {
        console.error('❌ Service role call was denied execute permission!');
        passed = false;
      } else {
        console.log('✅ Service role call was permitted to execute, but failed due to invalid data (expected):', error.message);
      }
    } else {
      console.log('✅ Service role call succeeded (unexpected but means execution is permitted).');
    }
  } catch (err) {
    console.error('❌ Service role call exception:', err);
    passed = false;
  }

  console.log('\n--- 2. Testing listing-images anonymous upload restriction ---');
  const dummyFile = Buffer.from('test listing image content');
  const testFileName = `test-hardening-${Date.now()}.jpg`;

  try {
    const { data, error } = await anonClient.storage
      .from('listing-images')
      .upload(testFileName, dummyFile, { contentType: 'image/jpeg' });

    if (error) {
      console.log('Anon upload returned error:', error);
      if (error.message.includes('Object not found') || error.message.includes('Permission') || error.statusCode === '403' || error.error === 'Unauthorized' || error.statusCode === 403 || error.statusCode === '401' || error.statusCode === 401) {
        console.log('✅ Anon upload was correctly blocked!');
      } else {
        console.error('❌ Anon upload failed with unexpected error:', error);
        passed = false;
      }
    } else {
      console.error('❌ Anon upload succeeded! Anonymous writes should be blocked.');
      await serviceClient.storage.from('listing-images').remove([testFileName]);
      passed = false;
    }
  } catch (err) {
    console.error('❌ Anon upload exception:', err);
    passed = false;
  }

  console.log('\n--- 3. Testing listing-images authenticated upload permission ---');
  const testEmail = `temp-test-${Date.now()}@gorentls.test`;
  const testPassword = 'SuperSecurePassword123!';
  let userId;

  try {
    const { data: userData, error: createError } = await serviceClient.auth.admin.createUser({
      email: testEmail,
      password: testPassword,
      email_confirm: true,
      user_metadata: { user_type: 'RENTER', fullName: 'Temp Hardening Test' }
    });

    if (createError) {
      console.error('❌ Failed to create temp user:', createError);
      passed = false;
      return;
    }

    userId = userData.user.id;
    console.log('Created temp test user:', userId);

    const authClient = createClient(supabaseUrl, anonKey, { auth: { persistSession: false } });
    const { data: sessionData, error: signInError } = await authClient.auth.signInWithPassword({
      email: testEmail,
      password: testPassword
    });

    if (signInError) {
      console.error('❌ Failed to sign in as temp user:', signInError);
      passed = false;
    } else {
      console.log('Signed in successfully as temp user');
      
      const { data: uploadData, error: uploadError } = await authClient.storage
        .from('listing-images')
        .upload(testFileName, dummyFile, { contentType: 'image/jpeg', upsert: true });

      if (uploadError) {
        console.error('❌ Authenticated user upload failed:', uploadError);
        passed = false;
      } else {
        console.log('✅ Authenticated user upload succeeded!');
        
        const { data: updateData, error: updateError } = await authClient.storage
          .from('listing-images')
          .upload(testFileName, dummyFile, { contentType: 'image/jpeg', upsert: true });
          
        if (updateError) {
          console.error('❌ Authenticated user update (upsert) failed:', updateError);
          passed = false;
        } else {
          console.log('✅ Authenticated user update (upsert) succeeded!');
        }

        const { data: deleteData, error: deleteError } = await authClient.storage
          .from('listing-images')
          .remove([testFileName]);

        if (deleteError) {
          console.error('❌ Authenticated user delete failed:', deleteError);
          passed = false;
        } else {
          console.log('✅ Authenticated user delete succeeded!');
        }
      }
    }
  } catch (err) {
    console.error('❌ Authenticated test exception:', err);
    passed = false;
  } finally {
    if (userId) {
      console.log('Cleaning up temp test user:', userId);
      const { error: deleteUserError } = await serviceClient.auth.admin.deleteUser(userId);
      if (deleteUserError) {
        console.error('❌ Failed to delete temp user:', deleteUserError);
      } else {
        console.log('Temp user deleted.');
      }
    }
    await serviceClient.storage.from('listing-images').remove([testFileName]);
  }

  console.log('\n--- 4. Testing SECURITY DEFINER triggers (handle_new_user) ---');
  if (userId) {
    try {
      const { data: publicUser, error: queryError } = await serviceClient
        .from('users')
        .select('*')
        .eq('id', userId)
        .single();

      if (queryError) {
        console.error('❌ Querying public.users failed:', queryError);
        passed = false;
      } else if (publicUser && publicUser.email === testEmail) {
        console.log('✅ handle_new_user trigger fired successfully! User profile created in public.users:', publicUser.id);
      } else {
        console.error('❌ public.users profile was not created or has incorrect email!');
        passed = false;
      }
    } catch (err) {
      console.error('❌ Querying public.users exception:', err);
      passed = false;
    }
  }

  console.log('\n--- 5. Testing public select access to listing-images ---');
  try {
    const { data, error } = await anonClient.storage
      .from('listing-images')
      .list('', { limit: 1 });

    if (error) {
      console.error('❌ Anonymous list/select failed:', error);
      passed = false;
    } else {
      console.log('✅ Anonymous list/select succeeded (public view is preserved).');
    }
  } catch (err) {
    console.error('❌ Anonymous SELECT exception:', err);
    passed = false;
  }

  console.log('\n======================================');
  if (passed) {
    console.log('🎉 ALL HARDENING VERIFICATION TESTS PASSED!');
    process.exit(0);
  } else {
    console.error('❌ SOME HARDENING VERIFICATION TESTS FAILED.');
    process.exit(1);
  }
}

runTests();
