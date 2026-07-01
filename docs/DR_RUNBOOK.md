# GoRentls Disaster Recovery Runbook

## 1. Supabase Database Restore (PITR)
Prerequisites: Supabase Pro tier with PITR enabled
Steps:
1. Go to Supabase Dashboard → Project → Settings → Database → Point in Time Recovery
2. Select target timestamp (minimum 1 minute before incident)
3. Click "Restore" — new project spins up, update NEXT_PUBLIC_SUPABASE_URL env var in Vercel
4. Verify: run `SELECT count(*) FROM bookings` — confirm row count matches pre-incident snapshot
5. Re-enable cron jobs from Vercel dashboard

## 2. Vercel Rollback
vercel rollback [deployment-url] --scope [team]
# Or via Vercel dashboard: Deployments → previous deployment → Promote to Production

## 3. Razorpay Webhook Replay
1. Go to Razorpay Dashboard → Webhooks → Events
2. Filter by event type and time range
3. For each missed event: click "Retry"
4. Verify: check `webhook_events` table for the event_id

## 4. Payout Emergency Pause
# Disable payout-engine cron immediately:
# Vercel Dashboard → Project → Settings → Crons → Disable /api/jobs/payout-engine

## 5. Kill Switches
NEXT_PUBLIC_PAYMENTS_ENABLED=false  → disables checkout page
NEXT_PUBLIC_BOOKINGS_ENABLED=false  → disables new booking creation
CRON_SECRET=[change value]          → invalidates all cron job invocations instantly
