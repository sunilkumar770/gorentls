/**
 * GoRentls Vehicle Payments Engine — Money & Integer-Paise Utilities
 * Enforces zero-floating-point financial integrity across all operations.
 */

/**
 * Rounds a fractional paise amount to the nearest integer paise using Round-Half-Up.
 * 
 * @param numerator - Calculated paise product (e.g. amount * bps)
 * @param denominator - Scale factor (e.g. 10,000 for basis points)
 * @returns Non-negative integer paise
 */
export function roundHalfUpPaise(numerator: number, denominator: number = 10000): number {
  if (!Number.isFinite(numerator)) {
    throw new Error('NUMERATOR_MUST_BE_FINITE_NUMBER');
  }
  if (!Number.isInteger(denominator) || denominator <= 0) {
    throw new Error('DENOMINATOR_MUST_BE_POSITIVE_INTEGER');
  }
  
  // Deterministic round-half-up
  const quotient = numerator / denominator;
  const rounded = Math.round(quotient);
  
  // Guard against negative zero (-0)
  return rounded === 0 ? 0 : rounded;
}

/**
 * Asserts that a value is a strictly positive integer in paise.
 */
export function assertPositiveIntegerPaise(value: unknown, fieldName: string): asserts value is number {
  if (typeof value !== 'number' || !Number.isInteger(value) || value <= 0) {
    throw new Error(`${fieldName}_MUST_BE_POSITIVE_INTEGER_PAISE`);
  }
}

/**
 * Asserts that a value is a non-negative integer in paise (>= 0).
 */
export function assertNonNegativeIntegerPaise(value: unknown, fieldName: string): asserts value is number {
  if (typeof value !== 'number' || !Number.isInteger(value) || value < 0) {
    throw new Error(`${fieldName}_MUST_BE_NON_NEGATIVE_INTEGER_PAISE`);
  }
}

/**
 * Converts standard Rupee amount to integer paise (e.g. 1500.50 -> 150050).
 */
export function toPaise(inr: number): number {
  if (!Number.isFinite(inr)) {
    throw new Error('INR_AMOUNT_MUST_BE_FINITE');
  }
  return Math.round(inr * 100);
}

/**
 * Formats integer paise into Indian Rupee string (e.g. 150000 -> "₹1,500.00").
 */
export function formatPaiseToInr(paise: number, includeSymbol: boolean = true): string {
  assertNonNegativeIntegerPaise(paise, 'PAISE_AMOUNT');
  const inr = paise / 100;
  const formatted = new Intl.NumberFormat('en-IN', {
    minimumFractionDigits: 2,
    maximumFractionDigits: 2,
  }).format(inr);

  return includeSymbol ? `₹${formatted}` : formatted;
}

/**
 * Double-entry balanced posting structure.
 */
export interface LedgerPosting {
  accountCode: string;
  direction: 'DEBIT' | 'CREDIT';
  amountPaise: number;
}

/**
 * Validates that total debits equal total credits for a set of postings.
 * Throws LEDGER_IMBALANCE error if there is any 1-paise variance.
 */
export function assertBalancedPostings(postings: LedgerPosting[], journalId?: string): boolean {
  if (!postings || postings.length === 0) {
    throw new Error(`LEDGER_EMPTY_POSTINGS: journal ${journalId || 'unknown'} has 0 postings`);
  }

  let totalDebits = 0;
  let totalCredits = 0;

  for (const posting of postings) {
    assertPositiveIntegerPaise(posting.amountPaise, `POSTING_${posting.accountCode}`);
    if (posting.direction === 'DEBIT') {
      totalDebits += posting.amountPaise;
    } else if (posting.direction === 'CREDIT') {
      totalCredits += posting.amountPaise;
    } else {
      throw new Error(`INVALID_POSTING_DIRECTION: ${(posting as any).direction}`);
    }
  }

  if (totalDebits === 0 || totalDebits !== totalCredits) {
    throw new Error(
      `LEDGER_IMBALANCE: journal ${journalId || 'unknown'} has debits=${totalDebits} paise vs credits=${totalCredits} paise`
    );
  }

  return true;
}
