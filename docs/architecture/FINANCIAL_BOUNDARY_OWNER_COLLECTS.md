# Financial & Legal Architecture: Direct Owner Settlement (`OWNER_COLLECTS`)

**Status:** ACTIVE PRODUCTION LAUNCH ARCHITECTURE  
**Platform Commission:** 0% (Beta Phase)  
**Custody of Funds:** ₹0 (Zero Platform Custody)  
**Payment Gateway Integration:** Completely Disabled / Bypassed  

---

## 1. Operating Model: `OWNER_COLLECTS`

GoRentls operates strictly as a verified peer-to-peer equipment discovery and rental facilitation platform.

```
+---------------+                    +---------------+
|    Renter     | --(Rental Request)-> |  Owner Desk   |
|               |                    |               |
|               | <-(Pickup/Inspect)- |               |
|               |                    |               |
|               | ==[Direct UPI/Cash]==> [Owner Account]
+---------------+                    +---------------+
           \                              /
            \--(Zero Platform Custody)---/
                          |
                    [ GoRentls ]
              (0% Fee, No Money Held)
```

1. **Zero Financial Intermediation**: GoRentls does **NOT** collect, escrow, hold, or disburse rental payments or security deposits.
2. **Direct Settlement**: Renters pay equipment owners directly upon equipment handover (via UPI, instant IMPS/NEFT, or cash).
3. **Direct Deposit Handling**: Security deposits are handed directly to the owner and returned upon return inspection.
4. **0% Beta Platform Fee**: GoRentls charges 0% commission to owners during this beta launch (`IS_BETA_ZERO_FEE = true`).

---

## 2. Regulatory & Statutory Boundaries

### A. Reserve Bank of India (RBI) Payment Aggregator Exemption
Because GoRentls never receives customer funds into an intermediary or nodal escrow account, GoRentls:
- Does not operate as a Payment Aggregator under RBI Master Directions (2020/2021).
- Has zero escrow audit, net-worth certification, or nodal reconciliation exposure.
- Bypasses PCI-DSS cardholder data environment (CDE) compliance scope.

### B. Goods & Services Tax (GST) & TCS Boundary
- **Platform Fee GST**: During beta, GoRentls charges ₹0, resulting in zero platform GST liability on marketplace commission.
- **Rental Tax Invoicing**: Tax-registered owners issue their own GST invoices directly to the renter for equipment rentals.
- **Section 52 TCS**: Under the direct owner collection model where marketplace operators do not intermediate funds, e-commerce operator TCS deduction requirements do not apply to direct offline settlements.

---

## 3. System Architecture & Technical Enforcement

| Component | Status | Implementation |
|---|---|---|
| **Database Flag** | Enabled | `public.feature_flags.IS_BETA_ZERO_FEE = true` |
| **Payment Gateway** | Disabled | Razorpay Route and checkout routes are completely decoupled. |
| **Earnings Calculator** | 100% to Owner | `create-listing/page.tsx` renders 100% payout to owner with "GoRentls charges 0% commission during beta" banner. |
| **Listing Details** | Transparent Copy | `ListingDetailClient.tsx` highlights *"Direct Owner Settlement (0% Platform Fee)"* and *"Pay ₹X upon pickup/delivery directly to owner"*. |

---

## 4. CA & Legal Sign-off Requirements

Before onboarding real owners, Chartered Accountant and legal counsel review shall verify:
1. Owner terms of service explicitly define the bailment agreement as directly between owner and renter.
2. Platform disclaimer confirms GoRentls does not guarantee equipment condition or act as an insurer.
3. Tax treatment reflects zero-commission marketplace discovery.
