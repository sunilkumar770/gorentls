# Phase 1: Production Hardening Implementation Guide

## Overview
This guide walks you through implementing the Phase 1 production hardening fixes for GoRentals. These changes address critical P0 issues identified in the forensic audit:
- Double booking prevention
- Payment idempotency
- State machine enforcement
- Financial ledger tracking
- Inventory holds

---

## Step 1: Run Database Migration

### Action
Execute the SQL migration file in your Supabase SQL Editor:

```bash
# File location:
supabase-migrations/001_phase1_hardening.sql
```

### What This Does
1. **Exclusion Constraint**: Prevents overlapping bookings on the same listing
2. **Idempotency Table**: Tracks processed events to prevent duplicates
3. **Financial Ledger**: Append-only record of all money movements
4. **Inventory Holds**: Temporary reservations during checkout
5. **State Machine Trigger**: Enforces valid booking status transitions
6. **Atomic RPC Function**: Safe payment confirmation with built-in idempotency
7. **Cleanup Functions**: Automated expiration of stale holds and pending bookings

### Verification
After running, verify the constraint exists:
```sql
SELECT conname FROM pg_constraint 
WHERE conname = 'no_double_booking';
-- Should return 1 row
```

---

## Step 2: Update Payment Confirmation Logic

### Files Changed
- `src/app/actions/payments.ts` - Updated `confirmPaymentAction` function

### Key Changes
1. **Server-Side Amount Validation**: Amounts now fetched from DB, never trusted from client
2. **Idempotency Key Generation**: Unique key per payment prevents duplicate processing
3. **Atomic RPC Call**: Uses new `confirm_payment_atomic` function
4. **Graceful Idempotency Handling**: Detects already-processed payments without error
5. **Non-Blocking Notifications**: Notification failures don't break payment flow

### Testing
```typescript
// Test idempotency by calling twice with same payment ID
await confirmPaymentAction({
  bookingId: '...',
  razorpayOrderId: 'order_123',
  razorpayPaymentId: 'pay_456',
  razorpaySignature: '...',
  paymentKind: 'ADVANCE'
});

// Second call should return ALREADY_APPLIED, not create duplicate
```

---

## Step 3: Set Up Supabase Cron Jobs

### Purpose
Automated cleanup of expired inventory holds and pending bookings

### Configuration
In Supabase Dashboard → Edge Functions → Cron:

**Job 1: Cleanup Expired Holds**
```sql
SELECT cleanup_expired_holds();
```
Schedule: Every 5 minutes

**Job 2: Cleanup Expired Pending Bookings**
```sql
SELECT cleanup_expired_pending_bookings();
```
Schedule: Every 5 minutes

### Alternative: Manual Setup
If Supabase Cron unavailable, create a simple Edge Function triggered hourly.

---

## Step 4: Update Booking Creation Flow (Optional but Recommended)

### Add Inventory Hold Before Checkout

Create new action in `src/app/actions/bookings.ts`:

```typescript
export async function createInventoryHold(
  listingId: string,
  startDate: string,
  endDate: string
) {
  const user = await getCurrentUser();
  if (!user) throw new Error('Unauthorized');

  const supabase = getSupabaseAdminClient();
  
  // Check for existing active holds on these dates
  const { data: existing } = await supabase
    .from('inventory_holds')
    .select('id')
    .eq('listing_id', listingId)
    .eq('status', 'ACTIVE')
    .or(`and(start_date.lte.${endDate},end_date.gte.${startDate})`)
    .maybeSingle();

  if (existing) {
    throw new Error('Dates are temporarily held by another user');
  }

  // Create hold with 10-minute TTL
  const expiresAt = new Date(Date.now() + 10 * 60 * 1000).toISOString();
  
  const { data: hold, error } = await supabase
    .from('inventory_holds')
    .insert({
      listing_id: listingId,
      user_id: user.id,
      start_date: startDate,
      end_date: endDate,
      expires_at: expiresAt,
      status: 'ACTIVE'
    })
    .select()
    .single();

  if (error) throw error;

  return hold;
}
```

### Convert Hold to Booking on Payment
Update the hold's `booking_id` field when booking is confirmed.

---

## Step 5: Build Admin Reconciliation Dashboard

### Simple Query for Drift Detection

Create admin page at `/admin/reconciliation`:

```sql
-- Find bookings marked CONFIRMED but with no financial transaction
SELECT b.id, b.total_amount, b.created_at
FROM bookings b
LEFT JOIN financial_transactions ft ON b.id = ft.booking_id
WHERE b.status IN ('CONFIRMED', 'IN_USE', 'COMPLETED')
  AND ft.id IS NULL;

-- Find successful transactions with no matching booking status
SELECT ft.id, ft.amount, ft.provider_transaction_id
FROM financial_transactions ft
LEFT JOIN bookings b ON ft.booking_id = b.id
WHERE ft.status = 'SUCCESS'
  AND (b.status IS NULL OR b.status = 'PENDING_PAYMENT');
```

### Frequency
Run this query daily or set up automated alert.

---

## Rollback Plan

If issues arise:

### 1. Disable State Machine Trigger
```sql
DROP TRIGGER IF EXISTS trg_enforce_booking_states ON bookings;
```

### 2. Remove Exclusion Constraint
```sql
ALTER TABLE bookings DROP CONSTRAINT IF EXISTS no_double_booking;
```

### 3. Revert Code Changes
Restore previous version of `src/app/actions/payments.ts` from git.

---

## Validation Checklist

After implementation, verify:

- [ ] Attempting double booking returns database error
- [ ] Calling payment confirmation twice returns `ALREADY_APPLIED`
- [ ] Invalid state transitions (e.g., CANCELLED → CONFIRMED) are rejected
- [ ] Financial transactions table has entries for each payment
- [ ] Expired holds are cleaned up within 5-10 minutes
- [ ] Pending bookings expire after 15 minutes without payment
- [ ] Server-side amount validation rejects manipulated payloads

---

## Next Steps (Phase 2)

After Phase 1 stabilizes (1-2 weeks):

1. **Build Admin Dashboard** for manual reconciliation
2. **Add Real-time Alerts** for drift detection
3. **Implement Inventory Holds** in checkout flow
4. **Add Retry Logic** for failed webhook handlers
5. **Create Audit Log Viewer** for operations team

---

## Support

For issues or questions:
- Check Supabase logs for RPC function errors
- Review `financial_transactions` table for failed payments
- Monitor `processed_events` for duplicate detection
