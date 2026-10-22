# GoRentls Vehicle Payments Engine — API Contracts Specification

**Document Version:** `1.2.0`  
**Base Path:** `/api/payments/vehicle`  
**Content-Type:** `application/json`

---

## 1. POST /api/payments/vehicle/quote

Generates a deterministic price quote and immutable statutory tax computation snapshot. Enforces the Four-Gate Pre-Flight check and document expiry guard before emitting the quote.

### Request Headers
```http
Authorization: Bearer <renter_jwt>
Content-Type: application/json
```

### Request Payload
```json
{
  "vehicleId": "3fa85f64-5717-4562-b3fc-2c963f66afa6",
  "startDateUtc": "2026-11-01T04:30:00.000Z",
  "endDateUtc": "2026-11-04T04:30:00.000Z",
  "placeOfSupplyStateCode": "36"
}
```

### Response (200 OK)
```json
{
  "quoteId": "quote_7890abcdef123456",
  "ruleVersionId": "v1.2-statutory-2026",
  "expiresAtUtc": "2026-10-21T10:15:00.000Z",
  "customerDocumentType": "GST_TAX_INVOICE_RULE_46",
  "currency": "INR",
  "breakdownPaise": {
    "baseRentalPaise": 1500000,
    "cgstPaise": 135000,
    "sgstPaise": 135000,
    "igstPaise": 0,
    "totalRentalGstPaise": 270000,
    "refundableDepositPaise": 500000,
    "grossCustomerPaymentPaise": 2270000,
    "tdsBasePaise": 1500000,
    "incomeTaxTdsPaise": 1500,
    "tdsCatchUpApplied": false,
    "tcsCgstPaise": 3750,
    "tcsSgstPaise": 3750,
    "tcsIgstPaise": 0,
    "totalGstTcsPaise": 7500,
    "netStoreSettlementPaise": 1761000
  },
  "formattedSummary": {
    "baseRentalInr": "15,000.00",
    "totalRentalGstInr": "2,700.00",
    "refundableDepositInr": "5,000.00",
    "grossCustomerPaymentInr": "22,700.00"
  }
}
```

### Error Responses
- `400 Bad Request`: `BASE_RENTAL_MUST_BE_POSITIVE_INTEGER_PAISE`, `INVALID_DATE_RANGE`.
- `409 Conflict`: `STORE_NOT_APPROVED`, `VEHICLE_NOT_APPROVED`, `COMMERCIAL_PLATE_REQUIRED`, `LISTING_NOT_PUBLISHED`, `PAYMENT_ACCOUNT_NOT_ENABLED`, `DOCUMENT_EXPIRY_CONFLICT`.

---

## 2. POST /api/payments/vehicle/checkout

Initiates booking checkout, acquires the PostgreSQL GiST exclusion lock (`AWAITING_PAYMENT`), and creates a Payment Aggregator order with Route transfer parameter `on_hold = true`.

### Request Headers
```http
Authorization: Bearer <renter_jwt>
Idempotency-Key: <uuid-v4>
Content-Type: application/json
```

### Request Payload
```json
{
  "quoteId": "quote_7890abcdef123456",
  "vehicleId": "3fa85f64-5717-4562-b3fc-2c963f66afa6",
  "startDateUtc": "2026-11-01T04:30:00.000Z",
  "endDateUtc": "2026-11-04T04:30:00.000Z"
}
```

### Response (201 Created)
```json
{
  "bookingId": "vb_8192a8b3-19cb-4c27-94a1-0e543bcefa91",
  "bookingStatus": "AWAITING_PAYMENT",
  "expiresAtUtc": "2026-10-21T10:15:00.000Z",
  "paymentOrderId": "order_RAZORPAY_12345678",
  "amountPaise": 2270000,
  "currency": "INR",
  "routeTransferOnHold": true
}
```

### Error Responses
- `409 Conflict`: `OVERLAPPING_BOOKING_EXCLUSION` (raised by PostgreSQL `no_overlapping_vehicle_bookings` GiST constraint).
- `503 Service Unavailable`: `PAYMENTS_KILL_SWITCH_ACTIVE`.

---

## 3. POST /api/webhooks/razorpay-vehicle

Asynchronously ingests gateway capture events. Enforces constant-time HMAC-SHA256 verification with dual-secret rotation, strips sensitive customer payment identifiers (VPA/card/phone), and persists to `transactional_outbox`.

### Request Headers
```http
X-Razorpay-Signature: <hmac_sha256_hex>
X-Razorpay-Event-Id: <event_unique_id>
Content-Type: application/json
```

### Response (200 OK)
```json
{
  "received": true,
  "eventId": "evt_99887766"
}
```

---

## 4. POST /api/payments/vehicle/handover

Executes vehicle physical delivery protocol at timestamp $T_s$. Verifies renter's original Driving Licence (LMV / MCWG), validates Handover OTP, records 4-corner inspection photos, transitions booking to `HANDED_OVER`, posts Double-Entry Journal #2, and releases the Route escrow hold (`on_hold = false`).

### Request Payload
```json
{
  "bookingId": "vb_8192a8b3-19cb-4c27-94a1-0e543bcefa91",
  "handoverOtp": "849201",
  "drivingLicenceVerified": true,
  "odometerReadingKm": 45200,
  "fuelLevelPct": 100,
  "inspectionPhotos": [
    "https://storage.gorentls.com/handover/photo1.jpg",
    "https://storage.gorentls.com/handover/photo2.jpg",
    "https://storage.gorentls.com/handover/photo3.jpg",
    "https://storage.gorentls.com/handover/photo4.jpg"
  ]
}
```

### Response (200 OK)
```json
{
  "bookingId": "vb_8192a8b3-19cb-4c27-94a1-0e543bcefa91",
  "bookingStatus": "HANDED_OVER",
  "journalId": "jnl_stage2_handover_4455",
  "settlementReleasedPaise": 1761000,
  "tdsWithheldPaise": 1500,
  "tcsWithheldPaise": 7500
}
```

---

## 5. POST /api/payments/vehicle/return

Executes vehicle check-in and security deposit settlement.

### Request Payload (Clean Return)
```json
{
  "bookingId": "vb_8192a8b3-19cb-4c27-94a1-0e543bcefa91",
  "claimRaised": false,
  "odometerReadingKm": 45850,
  "fuelLevelPct": 100
}
```

### Response (200 OK)
```json
{
  "bookingId": "vb_8192a8b3-19cb-4c27-94a1-0e543bcefa91",
  "bookingStatus": "COMPLETED",
  "depositRefundedPaise": 500000,
  "refundReference": "rfnd_razorpay_998811"
}
```

---

## 6. POST /api/payments/vehicle/cancel

Evaluates pre-pickup cancellation policy in `Asia/Kolkata` local timezone and processes tiered refund and ledger reversals.

### Tiers (Seconds Before Scheduled Pickup)
- $\ge 172,800\text{ sec}$ ($\ge 48\text{ Hours}$): $100\%$ Rent Refund, $100\%$ Deposit Release.
- $86,400\text{ to }172,799\text{ sec}$ ($24\text{h to }48\text{h}$): $50\%$ Rent Refund, $100\%$ Deposit Release.
- $< 86,400\text{ sec}$ ($< 24\text{ Hours}$): $0\%$ Rent Refund, $100\%$ Deposit Release.

### Response (200 OK)
```json
{
  "bookingId": "vb_8192a8b3-19cb-4c27-94a1-0e543bcefa91",
  "bookingStatus": "CANCELLED",
  "tierApplied": "TIER_48H_FULL_REFUND",
  "rentRefundPaise": 1770000,
  "depositRefundPaise": 500000,
  "totalRefundPaise": 2270000
}
```
