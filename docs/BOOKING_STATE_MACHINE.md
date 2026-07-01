# GoRentls Booking State Machine

This document details the standard state machine and lifecycle transitions for peer-to-peer bookings on GoRentls. All mutations are validated and processed via secure server actions or database RPC procedures.

## State Transition Flow

```mermaid
stateDiagram-v2
  [*] --> PENDING_PAYMENT : createBookingAction (renter)
  PENDING_PAYMENT --> CONFIRMED : payment.captured webhook (system)
  PENDING_PAYMENT --> CANCELLED : payment.failed webhook (system)
  CONFIRMED --> IN_USE : handoverBookingAction (owner)
  CONFIRMED --> CANCELLED : cancelBookingAction (renter/owner)
  IN_USE --> RETURNED : renterReturnBookingAction (renter)
  RETURNED --> COMPLETED : completeBookingAction (owner)
  COMPLETED --> [*]
  CANCELLED --> [*]
```

---

## 1. Booking Status Definition

*   **`PENDING_PAYMENT`**: The booking request has been created by the renter. The equipment dates are locked for a 15-minute checkout window.
*   **`CONFIRMED`**: Renter paid the required advance booking amount. The funds are held in the GoRentls escrow wallet.
*   **`IN_USE`**: The owner verified renter identity and handed over the equipment. Handover is blocked if the renter has not completed any final payments or security deposits.
*   **`RETURNED`**: The renter returned the item and completed the return check wizard (with photos).
*   **`COMPLETED`**: The owner confirmed the item was returned safely in its original condition. Platform fees are collected, and payouts are scheduled to the owner's bank account.
*   **`CANCELLED`**: The booking was aborted before completion. Escrow releases refunds back to the renter's bank account according to the Cancellation Policy.

---

## 2. Transition Handlers & Controls

### createBookingAction (Renter)
*   **Source state**: `None`
*   **Target state**: `PENDING_PAYMENT`
*   **Validation Gates**:
    *   Verifies that the renter is authenticated and is not trying to book their own listing.
    *   Checks for any overlapping booking date conflicts on the listing.

### payment.captured Webhook (Razorpay Callback)
*   **Source state**: `PENDING_PAYMENT`
*   **Target state**: `CONFIRMED`
*   **Action**: Locks the escrow ledger and schedules notifications for the owner.

### handoverBookingAction (Owner)
*   **Source state**: `CONFIRMED`
*   **Target state**: `IN_USE`
*   **Validation Gates**:
    *   Verifies that the caller is the owner of the listing.
    *   Checks that the renter's payment status is fully `PAID` (remaining balance and security deposit settled).

### renterReturnBookingAction (Renter)
*   **Source state**: `IN_USE`
*   **Target state**: `RETURNED`
*   **Action**: Captures condition verification photos and updates return timestamps.

### completeBookingAction (Owner)
*   **Source state**: `RETURNED`
*   **Target state**: `COMPLETED`
*   **Action**: Unlocks escrow ledger, triggers the payout schedule to the owner's fund account, and completes the rental lifecycle.
