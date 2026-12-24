-- Optional DBA check only. Run one transaction at a time with existing
-- read-only metadata access. Do not put cloud credentials in the CI runner.
BEGIN READ ONLY;
SELECT version FROM supabase_migrations.schema_migrations ORDER BY version;
ROLLBACK;

BEGIN READ ONLY;
SELECT current_setting('cron.timezone',true) AS cron_timezone,
       current_setting('cron.launch_active_jobs',true) AS launch_active_jobs;
-- Counts by job schedule only. Do not disclose job commands or headers.
SELECT jobname, schedule, active, count(*) AS definitions
FROM cron.job
WHERE jobname IN ('payout-engine-job','refund-retry-job',
                  'daily-reconciliation-job','expire-pending-bookings',
                  'nightly-ledger-audit')
GROUP BY jobname,schedule,active ORDER BY jobname;
SELECT count(*) AS other_active_jobs FROM cron.job
WHERE active AND coalesce(jobname,'') NOT IN ('payout-engine-job',
 'refund-retry-job','daily-reconciliation-job','expire-pending-bookings',
 'nightly-ledger-audit');
ROLLBACK;

BEGIN READ ONLY;
SELECT c.relname,t.tgname,t.tgenabled, p.proname
FROM pg_trigger t JOIN pg_class c ON c.oid=t.tgrelid
JOIN pg_proc p ON p.oid=t.tgfoid
WHERE c.relnamespace='public'::regnamespace AND NOT t.tgisinternal
 AND c.relname IN ('bookings','payments','refund_outbox','payouts','ledger_transactions')
ORDER BY 1,2;
ROLLBACK;
