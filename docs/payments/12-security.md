# GoRentls Vehicle Payments Engine — Security & Data Retention Architecture

**Document Version:** `1.2.0`  
**Classification:** Security Architecture & Compliance Runbook

---

## 1. Global Payments Kill Switch

The payments engine includes an immediate, cluster-wide emergency kill switch controlled via the environment variable or `feature_flags` table:

$$\boxed{\text{PAYMENTS\_KILL\_SWITCH} = \text{true}}$$

### Kill Switch Semantics
1. **New Orders Blocked**: `POST /api/payments/vehicle/checkout` immediately rejects new payment order creation with `HTTP 503 Service Paused (PAYMENTS_TEMPORARILY_OFFLINE)`.
2. **Webhooks Preserved**: Ingestion endpoints (`POST /api/webhooks/razorpay-vehicle`) remain fully active to safely capture inflight transactions and prevent outbox drops.
3. **Refunds Preserved**: Return deposit releases and customer pre-pickup cancellation refund routes remain active to protect customer funds.
4. **Escrow Holds Preserved**: Route sub-merchant transfers remain locked (`on_hold = true`) to prevent financial leakage during investigation.

---

## 2. Customer PII Masking & Ingestion Hygiene

Payment gateway webhooks carry sensitive customer financial identifiers. Before any payload is persisted to `public.transactional_outbox` or application logs, it must undergo deterministic sanitization:

```typescript
export function sanitizeGatewayPayload(rawPayload: Record<string, any>): Record<string, any> {
  const sanitized = JSON.parse(JSON.stringify(rawPayload));

  // Strip VPA / UPI handles
  if (sanitized?.payload?.payment?.entity?.vpa) {
    sanitized.payload.payment.entity.vpa = '***@vpa-masked';
  }
  // Strip card numbers (store only network & last4)
  if (sanitized?.payload?.payment?.entity?.card) {
    const last4 = sanitized.payload.payment.entity.card.last4;
    const network = sanitized.payload.payment.entity.card.network;
    sanitized.payload.payment.entity.card = { network, last4: `****${last4}` };
  }
  // Strip customer contact phone numbers
  if (sanitized?.payload?.payment?.entity?.contact) {
    sanitized.payload.payment.entity.contact = '+91******' + sanitized.payload.payment.entity.contact.slice(-4);
  }
  // Strip customer email
  if (sanitized?.payload?.payment?.entity?.email) {
    sanitized.payload.payment.entity.email = 'masked-user@gorentls.internal';
  }

  return sanitized;
}
```

---

## 3. Statutory Data Retention Schedules

Data retention complies strictly with Indian statutory accounting and tax laws:

| Data Category | Storage Mechanism | Retention Period | Statutory Authority |
| :--- | :--- | :--- | :--- |
| **Raw Gateway Logs** | Encrypted Object Storage (AES-256-GCM) | **90 Days** (Auto-Purged) | RBI Cyber Security Framework for PAs |
| **Outbox Events** | PostgreSQL `public.transactional_outbox` | **180 Days** | Operational Traceability |
| **Immutable Tax Snapshots** | PostgreSQL `public.vehicle_bookings` | **8 Financial Years** | Section 148A, Income-tax Act, 1961 |
| **Double-Entry Ledger Journals**| PostgreSQL `public.ledger_journals` | **8 Financial Years** | Section 36, CGST Act, 2017 |
| **Customer Tax Invoices** | S3 Private Bucket / SHA-256 Hash | **8 Financial Years** | Rule 46, CGST Rules, 2017 |
| **Handover DL & Inspection Photos**| Private Bucket / Signed URLs | **3 Years** (Dispute Window) | Limitation Act, 1963 |
