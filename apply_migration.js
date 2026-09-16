const fs = require('fs');
const path = require('path');
const { Client } = require('./gorentals-frontend/node_modules/pg');

const dbConfig = {
  user: process.env.SUPABASE_DB_USER || 'postgres.snxcehmbwdqrsyxjhene',
  password: process.env.SUPABASE_DB_PASSWORD || '',
  host: process.env.SUPABASE_DB_HOST || 'aws-1-ap-south-1.pooler.supabase.com',
  port: parseInt(process.env.SUPABASE_DB_PORT || '5432', 10),
  database: process.env.SUPABASE_DB_NAME || 'postgres',
  ssl: process.env.SUPABASE_SSL_REJECT_UNAUTHORIZED === 'false' ? { rejectUnauthorized: false } : true
};

async function main() {
  const args = process.argv.slice(2);
  if (args.length === 0) {
    console.error('Please specify the migration SQL file path as an argument.');
    console.error('Example: node apply_migration.js supabase/migrations/20260628000004_add_kyc_fields.sql');
    process.exit(1);
  }

  const relativePath = args[0];
  const absolutePath = path.resolve(process.cwd(), relativePath);

  if (!fs.existsSync(absolutePath)) {
    console.error(`Error: Migration file not found at ${absolutePath}`);
    process.exit(1);
  }

  const sql = fs.readFileSync(absolutePath, 'utf8');
  console.log(`Reading migration: ${relativePath}`);

  const client = new Client(dbConfig);
  try {
    await client.connect();
    console.log('Connected to Supabase production database.');
    
    // Execute SQL statement
    await client.query(sql);
    console.log('Migration applied successfully!');

    // Invalidate and reload PostgREST schema cache to ensure RPC/table changes are immediately recognized
    try {
      await client.query("NOTIFY pgrst, 'reload schema';");
      console.log("PostgREST schema cache invalidated successfully (NOTIFY pgrst, 'reload schema').");
    } catch (notifyErr) {
      console.warn("Could not notify PostgREST of schema reload:", notifyErr.message);
    }
    
    // Save to schema_migrations history table (or mock it since we are tracking version)
    try {
      const version = path.basename(relativePath).split('_')[0];
      if (/^\d+$/.test(version)) {
        await client.query(`
          CREATE TABLE IF NOT EXISTS supabase_migrations.schema_migrations (
            version text PRIMARY KEY
          );
        `);
        await client.query(`
          INSERT INTO supabase_migrations.schema_migrations (version) 
          VALUES ($1) 
          ON CONFLICT (version) DO NOTHING;
        `, [version]);
        console.log(`Saved version ${version} to schema_migrations.`);
      }
    } catch (historyErr) {
      console.warn('Could not record version in schema_migrations (expected if table has different structure):', historyErr.message);
    }

  } catch (err) {
    console.error('Error applying migration:', err.stack || err.message);
    process.exit(1);
  } finally {
    await client.end();
  }
}

main();
