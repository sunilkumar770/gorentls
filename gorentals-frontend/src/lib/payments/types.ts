/**
 * GoRentls Vehicle Payments Engine — Core Domain Types
 */

export type LegalEntityType = 
  | 'INDIVIDUAL' 
  | 'HUF' 
  | 'PARTNERSHIP' 
  | 'LLP' 
  | 'PRIVATE_LIMITED' 
  | 'PUBLIC_LIMITED' 
  | 'OTHER';

export type TaxStatus = 
  | 'GST_REGULAR_ACTIVE' 
  | 'GST_UNREGISTERED_DECLARED' 
  | 'GST_UNREGISTERED_ELIGIBLE' 
  | 'GST_REGISTRATION_PENDING' 
  | 'GST_COMPOSITION';

export interface StoreTaxProfile {
  storeId: string;
  entityType: LegalEntityType;
  taxStatus: TaxStatus;
  stateCode: string; // 2-digit GST state code (e.g. '36' for Telangana)
  panFurnished: boolean;
  aadhaarFurnished: boolean;
  cumulativeGrossPaiseFy: number;
  netTdsDeductedPaiseFy: number;
}

export interface BookingTaxInput {
  vehicleId: string;
  baseRentalPaise: number;
  vehicleGstRateBps: number; // e.g. 1800 for 18%
  placeOfSupplyStateCode: string;
  refundableDepositPaise: number;
}

export type TdsBaseMode = 'TAXABLE_EXCL_GST' | 'GROSS_INCL_GST' | 'TODO_CA';

export interface EffectiveTaxConfig {
  ruleVersionId: string;
  tdsBaseMode: TdsBaseMode;
  tdsStandardRateBps: number; // default 10 bps (0.1%)
  tdsNoPanRateBps: number; // default 500 bps (5.0%)
  individualHufThresholdPaise: number; // default 50,000,000 paise (₹5,00,000)
  tcsTotalRateBps: number; // default 50 bps (0.5%)
  tcsAppliesToUnregistered: boolean; // default false
  allowCompositionServiceStores?: boolean; // default false
}

export type CustomerDocumentType = 
  | 'GST_TAX_INVOICE_RULE_46' 
  | 'RENTAL_RECEIPT_NOT_A_GST_INVOICE';

export interface TaxComputationSnapshot {
  ruleVersionId: string;
  customerDocumentType: CustomerDocumentType;
  baseRentalPaise: number;
  cgstPaise: number;
  sgstPaise: number;
  igstPaise: number;
  totalRentalGstPaise: number;
  refundableDepositPaise: number;
  grossCustomerPaymentPaise: number;
  tdsBasePaise: number;
  incomeTaxTdsPaise: number;
  tdsCatchUpApplied: boolean;
  tcsCgstPaise: number;
  tcsSgstPaise: number;
  tcsIgstPaise: number;
  totalGstTcsPaise: number;
  netStoreSettlementPaise: number;
  updatedCumulativeGrossPaiseFy: number;
  updatedNetTdsDeductedPaiseFy: number;
}

export interface FourGateStoreRecord {
  storeId: string;
  onboardingStatus: 'APPROVED' | 'DRAFT' | 'SUBMITTED' | 'UNDER_REVIEW' | 'REJECTED' | 'SUSPENDED';
  kycVerified: boolean;
  paymentStatus: 'PAYMENT_ENABLED' | 'PAYMENT_DISABLED' | 'SUSPENDED';
  subMerchantAccountId?: string | null;
}

export interface FourGateVehicleRecord {
  vehicleId: string;
  vehicleStatus: 'APPROVED' | 'PENDING' | 'REJECTED' | 'ARCHIVED';
  plateStyle: 'BLACK_WITH_YELLOW_COMMERCIAL' | 'WHITE_PRIVATE' | 'OTHER';
  commercialInsuranceActive: boolean;
  hasHireOrRewardExclusion: boolean;
  rcExpiryUtc: string;
  permitExpiryUtc: string;
  fitnessExpiryUtc: string;
  pucExpiryUtc: string;
  insuranceExpiryUtc: string;
}

export interface FourGateListingRecord {
  listingId: string;
  listingStatus: 'PUBLISHED' | 'DRAFT' | 'ARCHIVED';
  collectionModel: 'PA_ESCROW_ROUTE' | 'OWNER_COLLECTS_CONTROLLED';
}

export interface FourGateBookingEligibilityResult {
  allowed: boolean;
  failedGates: string[];
  reasons: string[];
  documentExpiryEarliestUtc?: string;
}

export interface CancellationRefundResult {
  bookingId: string;
  tierApplied: 'TIER_48H_FULL_REFUND' | 'TIER_24H_PARTIAL_REFUND' | 'TIER_0H_NO_RENT_REFUND';
  secondsBeforePickup: number;
  rentRefundPaise: number;
  depositRefundPaise: number;
  totalRefundPaise: number;
  storeCancellationPayoutPaise: number;
  tdsReversalPaise: number;
}
