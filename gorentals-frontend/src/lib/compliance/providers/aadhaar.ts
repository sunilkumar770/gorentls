// src/lib/compliance/providers/aadhaar.ts
// Documented Extension Point for Aadhaar Identity Verification
// ==============================================================================
// REGULATORY COMPLIANCE DIRECTIVE: DO NOT BUILD LIVE DIRECT INTEGRATION
// ==============================================================================
// Under Section 29 of the Aadhaar (Targeted Delivery of Financial and Other
// Subsidies, Benefits and Services) Act 2016 and UIDAI (Authentication and Offline
// Verification) Regulations:
//
// 1. NON-STORABILITY:
//    The 12-digit plaintext Aadhaar number and core biometric information MUST NEVER
//    be stored on platform servers, logs, or databases.
//
// 2. AUTHORIZED IMPLEMENTATION PATHWAYS (When activated by Legal/Compliance):
//    Pathway A: DigiLocker Paperless Offline e-KYC XML:
//      - Renter/Owner authorizes consent on DigiLocker (licensed under Information
//        Technology Act 2000).
//      - The server receives cryptographically signed XML containing:
//          * Name, DOB, Gender, Address
//          * Masked Aadhaar number: `XXXXXXXX` + last 4 digits
//          * Photo (Base64 JPEG)
//      - Database stores ONLY: `aadhaar_last4`, `xml_sha256_hash`, and verification timestamp.
//
//    Pathway B: UIDAI Licensed KUA/AUA Agency API:
//      - Requires platform accreditation or intermediary partnership with a licensed
//        KYC User Agency (KUA) registered with UIDAI.
//      - Operates via OTP-based authentication.
//
// 3. DPDP ACT 2023 MINIMALITY:
//    Rental verification requires proof of identity, not perpetual Aadhaar custody.
// ==============================================================================

export interface AadhaarVerificationInput {
  aadhaarLast4: string;
  expectedName: string;
  otp?: string;
  digiLockerTransactionId?: string;
}

export interface AadhaarProviderResult {
  provider: string;
  referenceId: string;
  status: 'SUCCESS' | 'FAILED' | 'ERROR' | 'INCONCLUSIVE';
  verificationStatus: 'PENDING' | 'VERIFIED' | 'FAILED' | 'MANUAL_REVIEW';
  aadhaarLast4: string;
  verifiedName?: string;
  nameMatch?: boolean;
  nameMatchScore?: number;
  rawResponse: Record<string, any>;
  errorMessage?: string;
}

export interface AadhaarVerificationProvider {
  /**
   * Extension point for future DigiLocker / UIDAI offline e-KYC verification.
   */
  verifyAadhaar(input: AadhaarVerificationInput): Promise<AadhaarProviderResult>;
}

/**
 * Deferred Aadhaar Provider Stub.
 * Fails closed and documents the extension contract.
 */
export class DeferredAadhaarVerificationProvider implements AadhaarVerificationProvider {
  private readonly providerName: string;

  constructor(providerName = 'AADHAAR_DEFERRED_STUB') {
    this.providerName = providerName;
  }

  async verifyAadhaar(input: AadhaarVerificationInput): Promise<AadhaarProviderResult> {
    return {
      provider: this.providerName,
      referenceId: `deferred_aadhaar_${Date.now()}`,
      status: 'INCONCLUSIVE',
      verificationStatus: 'MANUAL_REVIEW',
      aadhaarLast4: input.aadhaarLast4 || '0000',
      errorMessage:
        'Aadhaar verification is deferred. Platform policy mandates PAN + GSTIN/Bank verification or DigiLocker offline e-KYC integration via licensed KUA.',
      rawResponse: {
        deferred: true,
        reason: 'Aadhaar direct integration deferred per regulatory guidelines (Aadhaar Act Section 29)',
      },
    };
  }
}

/**
 * Extension Point Factory: returns configured Aadhaar verification provider.
 */
export function getAadhaarVerificationProvider(): AadhaarVerificationProvider {
  return new DeferredAadhaarVerificationProvider();
}
