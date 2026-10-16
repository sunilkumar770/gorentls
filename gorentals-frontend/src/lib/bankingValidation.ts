// src/lib/bankingValidation.ts
export function validateBankAccountInput(
  bankAccountNumber: unknown,
  ifscCode: unknown,
  accountHolderName: unknown
): { valid: boolean; error?: string; cleanAccount?: string; cleanIfsc?: string; cleanName?: string } {
  if (!bankAccountNumber || !ifscCode || !accountHolderName) {
    return { valid: false, error: 'Missing bank account number, IFSC code, or account holder name' };
  }

  const cleanAccount = String(bankAccountNumber).trim();
  const cleanIfsc = String(ifscCode).trim().toUpperCase();
  const cleanName = String(accountHolderName).trim();

  if (!/^\d{9,18}$/.test(cleanAccount)) {
    return { valid: false, error: 'Invalid bank account number. Must be between 9 and 18 numeric digits.' };
  }

  if (!/^[A-Z]{4}0[A-Z0-9]{6}$/.test(cleanIfsc)) {
    return { valid: false, error: 'Invalid IFSC code format. Expected 11 alphanumeric characters (e.g., HDFC0001234).' };
  }

  if (cleanName.length < 2 || cleanName.length > 120) {
    return { valid: false, error: 'Invalid account holder name length.' };
  }

  return { valid: true, cleanAccount, cleanIfsc, cleanName };
}
