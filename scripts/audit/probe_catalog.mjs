import { createRequire } from 'module';
import path from 'path';
import { fileURLToPath } from 'url';

const __filename = fileURLToPath(import.meta.url);
const __dirname = path.dirname(__filename);
const frontendDir = path.resolve(__dirname, '../../gorentals-frontend');
const require = createRequire(path.join(frontendDir, 'package.json'));

const { createClient } = require('@supabase/supabase-js');
const dotenv = require('dotenv');

dotenv.config({ path: path.join(frontendDir, '.env.local') });

const supabaseUrl = process.env.NEXT_PUBLIC_SUPABASE_URL || process.env.SUPABASE_URL;
const supabaseKey = process.env.SUPABASE_SERVICE_ROLE_KEY;

const supabase = createClient(supabaseUrl, supabaseKey, {
  auth: { autoRefreshToken: false, persistSession: false },
});

async function probe() {
  console.log('--- Testing PostgREST Catalog Access ---');

  // Test 1: pg_policies
  try {
    const { data, error } = await supabase.schema('pg_catalog').from('pg_policies').select('*').limit(5);
    console.log('pg_catalog.pg_policies:', error ? error.message : `Success (${data.length} rows)`);
  } catch (e) {
    console.log('pg_policies error:', e.message);
  }

  // Test 2: information_schema.table_constraints
  try {
    const { data, error } = await supabase.schema('information_schema').from('table_constraints').select('*').eq('table_name', 'user_profiles');
    console.log('information_schema.table_constraints on user_profiles:', error ? error.message : `Success (${data.length} rows)`);
    if (data) console.log(JSON.stringify(data, null, 2));
  } catch (e) {
    console.log('table_constraints error:', e.message);
  }

  // Test 3: information_schema.check_constraints
  try {
    const { data, error } = await supabase.schema('information_schema').from('check_constraints').select('*').limit(5);
    console.log('information_schema.check_constraints:', error ? error.message : `Success (${data.length} rows)`);
  } catch (e) {
    console.log('check_constraints error:', e.message);
  }

  // Test 4: Can we query pg_trigger or triggers?
  try {
    const { data, error } = await supabase.schema('information_schema').from('triggers').select('*').eq('event_object_table', 'user_profiles');
    console.log('information_schema.triggers on user_profiles:', error ? error.message : `Success (${data.length} rows)`);
    if (data) console.log(JSON.stringify(data, null, 2));
  } catch (e) {
    console.log('triggers error:', e.message);
  }
}

probe();
