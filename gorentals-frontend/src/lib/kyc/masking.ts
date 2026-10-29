// src/lib/kyc/masking.ts
// Secure PII Masking Utilities for PAN, Bank Accounts, and Aadhaar (R3.2 Compliance)

/**
 * Masks raw PAN numbers so full plaintext is never rendered in the DOM.
 * Displays 'ABCDE****F' for 10-char PANs, or '•••• •••• {last4}'
 */
export function formatPanMasked(pan: string | null | undefined): string {
  if (!pan || typeof pan !== 'string') return 'N/A';
  const clean = pan.trim().toUpperCase();
  if (clean.length === 10) {
    return `${clean.slice(0, 5)}****${clean.slice(9)}`;
  }
  if (clean.length > 4) {
    return `•••• •••• ${clean.slice(-4)}`;
  }
  return '••••';
}

/**
 * Masks bank account numbers so full plaintext is never rendered in the DOM.
 * Displays '•••• •••• {last4}' or '**** **** {last4}'
 */
export function formatBankAccountMasked(accountNumber: string | null | undefined): string {
  if (!accountNumber || typeof accountNumber !== 'string') return 'N/A';
  const clean = accountNumber.trim();
  if (clean.length <= 4) {
    return clean;
  }
  const last4 = clean.slice(-4);
  return `•••• •••• ${last4}`;
}
