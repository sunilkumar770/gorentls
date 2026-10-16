// src/lib/kyc/declarations.ts
import crypto from 'crypto';

export const GST_DECL_VERSION = 'GST_DECL_V1';

export const COMMON_DISCLAIMER =
  'I understand GoRentls relies on this declaration, may verify it, may suspend listings or payouts if it is found to be false, and is not responsible for my tax compliance.';

export const DECLARATIONS = {
  U1: {
    key: 'U1',
    title: 'Unregistered Supplier Statutory Declaration',
    text: `I declare that I am not registered under GST. My aggregate annual turnover from all supplies, across all my businesses and platforms, is below the threshold for mandatory GST registration under applicable law (currently Rs 20 lakh per year for service suppliers in most states). I will not collect GST from renters. I will register and inform GoRentls immediately if my turnover crosses the threshold or the law otherwise requires registration. All information I have provided is true and correct, and I accept responsibility for any false declaration. ${COMMON_DISCLAIMER}`,
  },
  R1: {
    key: 'R1',
    title: 'Registered Supplier GST Collection Confirmation',
    text: `I confirm that the GSTIN provided is valid and belongs to me or my business, and that I am eligible to collect and remit GST on my rentals under applicable law. I will do so accurately and keep my registration active. ${COMMON_DISCLAIMER}`,
  },
  R2: {
    key: 'R2',
    title: 'Registered Supplier Non-Collection Declaration',
    text: `I confirm that I am registered under GST but am not collecting GST on rentals for the reason stated. I will notify GoRentls if this changes. ${COMMON_DISCLAIMER}`,
  },
  P1: {
    key: 'P1',
    title: 'Payout Account Authorization',
    text: 'This UPI ID belongs to me or my business, and I authorise GoRentls to send my rental payouts to it.',
  },
  FINAL_CONSENT: {
    key: 'FINAL_CONSENT',
    title: 'Final Truth & Accuracy Consent',
    text: 'I confirm all the information above is accurate and complete.',
  },
} as const;

export type DeclarationKey = keyof typeof DECLARATIONS;

/**
 * Computes deterministic SHA-256 hash of declaration text for append-only audit trail
 */
export function hashDeclarationText(text: string): string {
  return crypto.createHash('sha256').update(text.trim()).digest('hex');
}
