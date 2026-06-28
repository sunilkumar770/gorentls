# GoRentls Production Environment Variables Configuration

The following variables are required to be set in Vercel to secure payment actions, webhooks, and cron job triggers.

## Environment Variables

| Variable Name | Environment | Description | Example / Value | Source |
|:---|:---|:---|:---|:---|
| `RAZORPAY_WEBHOOK_SECRET` | Production | Secret key used to verify HMAC signature of inbound Razorpay webhook callbacks. | `pjMGDypSnDKbdfoBbgPDnbvf` | Razorpay Dashboard > Webhooks |
| `CRON_SECRET` | Production | Secret token sent in headers to authorize Next.js background cron jobs. | `cr_sec_gorentls_2026_prod_job_secret` | Random secure string |
| `RAZORPAYX_ACCOUNT_NUMBER` | Production | Your RazorpayX merchant account number used for payouts. | `456090001234` | RazorpayX Dashboard |

## Instructions to configure in Vercel

1. Open the Vercel Dashboard for `gorentals-frontend`.
2. Go to **Settings** > **Environment Variables**.
3. Add the three keys above, selecting **Production** (and optionally **Preview**) as target environments.
4. Mark them all as **Sensitive** (encrypted).
5. Trigger a new deployment to apply the environment variables:
   ```bash
   npx vercel --prod --yes
   ```
