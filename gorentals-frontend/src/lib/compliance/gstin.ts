// src/lib/compliance/gstin.ts
// Robust Indian GSTIN Validator & Check-Digit Calculation (ISO/IEC 7064 Mod 36,36 equivalent)

export const GSTIN_REGEX = /^[0-9]{2}[A-Z]{5}[0-9]{4}[A-Z]{1}[1-9A-Z]{1}Z[0-9A-Z]{1}$/;
export const GST_ALPHABET = '0123456789ABCDEFGHIJKLMNOPQRSTUVWXYZ';

/**
 * Mapping of 2-digit Indian GST State Codes to 2-letter state abbreviations and canonical names
 */
export const GST_STATE_CODE_MAP: Record<string, { code: string; abbr: string; name: string }> = {
  '01': { code: '01', abbr: 'JK', name: 'Jammu and Kashmir' },
  '02': { code: '02', abbr: 'HP', name: 'Himachal Pradesh' },
  '03': { code: '03', abbr: 'PB', name: 'Punjab' },
  '04': { code: '04', abbr: 'CH', name: 'Chandigarh' },
  '05': { code: '05', abbr: 'UK', name: 'Uttarakhand' },
  '06': { code: '06', abbr: 'HR', name: 'Haryana' },
  '07': { code: '07', abbr: 'DL', name: 'Delhi' },
  '08': { code: '08', abbr: 'RJ', name: 'Rajasthan' },
  '09': { code: '09', abbr: 'UP', name: 'Uttar Pradesh' },
  '10': { code: '10', abbr: 'BR', name: 'Bihar' },
  '11': { code: '11', abbr: 'SK', name: 'Sikkim' },
  '12': { code: '12', abbr: 'AR', name: 'Arunachal Pradesh' },
  '13': { code: '13', abbr: 'NL', name: 'Nagaland' },
  '14': { code: '14', abbr: 'MN', name: 'Manipur' },
  '15': { code: '15', abbr: 'MZ', name: 'Mizoram' },
  '16': { code: '16', abbr: 'TR', name: 'Tripura' },
  '17': { code: '17', abbr: 'ML', name: 'Meghalaya' },
  '18': { code: '18', abbr: 'AS', name: 'Assam' },
  '19': { code: '19', abbr: 'WB', name: 'West Bengal' },
  '20': { code: '20', abbr: 'JH', name: 'Jharkhand' },
  '21': { code: '21', abbr: 'OD', name: 'Odisha' },
  '22': { code: '22', abbr: 'CG', name: 'Chhattisgarh' },
  '23': { code: '23', abbr: 'MP', name: 'Madhya Pradesh' },
  '24': { code: '24', abbr: 'GJ', name: 'Gujarat' },
  '26': { code: '26', abbr: 'DN', name: 'Dadra and Nagar Haveli and Daman and Diu' },
  '27': { code: '27', abbr: 'MH', name: 'Maharashtra' },
  '29': { code: '29', abbr: 'KA', name: 'Karnataka' },
  '30': { code: '30', abbr: 'GA', name: 'Goa' },
  '31': { code: '31', abbr: 'LD', name: 'Lakshadweep' },
  '32': { code: '32', abbr: 'KL', name: 'Kerala' },
  '33': { code: '33', abbr: 'TN', name: 'Tamil Nadu' },
  '34': { code: '34', abbr: 'PY', name: 'Puducherry' },
  '35': { code: '35', abbr: 'AN', name: 'Andaman and Nicobar Islands' },
  '36': { code: '36', abbr: 'TS', name: 'Telangana' },
  '37': { code: '37', abbr: 'AP', name: 'Andhra Pradesh' },
  '38': { code: '38', abbr: 'LA', name: 'Ladakh' },
  '97': { code: '97', abbr: 'OT', name: 'Other Territory' },
  '99': { code: '99', abbr: 'CS', name: 'Centre Jurisdiction' },
};

/**
 * Normalizes state code or abbreviation to 2-digit GST state code.
 */
export function normalizeStateCode(input: string): string | null {
  if (!input) return null;
  const clean = input.trim().toUpperCase();
  if (GST_STATE_CODE_MAP[clean]) {
    return clean;
  }
  for (const entry of Object.values(GST_STATE_CODE_MAP)) {
    if (entry.abbr === clean || entry.name.toUpperCase() === clean) {
      return entry.code;
    }
  }
  // Alternate abbreviations
  if (clean === 'TG') return '36';
  if (clean === 'OR') return '21';
  if (clean === 'CT') return '22';
  if (clean === 'UA') return '05';
  return null;
}

/**
 * Checks if the GSTIN string strictly matches the 15-character canonical format
 */
export function validateGstinFormat(gstin: string): boolean {
  if (!gstin || typeof gstin !== 'string') return false;
  const normalized = gstin.trim().toUpperCase();
  if (normalized.length !== 15) return false;
  if (!GSTIN_REGEX.test(normalized)) return false;

  const stateCode = normalized.substring(0, 2);
  return Boolean(GST_STATE_CODE_MAP[stateCode]);
}

/**
 * Computes the 15th check digit for a 14-character GSTIN prefix using GSTN Mod 36 algorithm
 */
export function computeGstinCheckDigit(first14Chars: string): string {
  if (!first14Chars || first14Chars.length !== 14) {
    throw new Error(`GSTIN check digit calculation requires exactly 14 characters, received ${first14Chars?.length ?? 0}`);
  }

  const normalized = first14Chars.trim().toUpperCase();
  let sum = 0;

  for (let i = 0; i < 14; i++) {
    const char = normalized[i];
    const charValue = GST_ALPHABET.indexOf(char);
    if (charValue === -1) {
      throw new Error(`Invalid character '${char}' at index ${i} in GSTIN`);
    }

    // Alternating factor: 1 for even index (0, 2, ...), 2 for odd index (1, 3, ...)
    const factor = (i % 2 === 0) ? 1 : 2;
    const product = charValue * factor;
    const quotient = Math.floor(product / 36);
    const remainder = product % 36;
    sum += quotient + remainder;
  }

  const checkValue = (36 - (sum % 36)) % 36;
  return GST_ALPHABET[checkValue];
}

/**
 * Validates that the 15th character of the GSTIN matches the computed check digit
 */
export function validateGstinChecksum(gstin: string): boolean {
  if (!validateGstinFormat(gstin)) return false;
  const normalized = gstin.trim().toUpperCase();
  const first14 = normalized.substring(0, 14);
  const expectedCheckDigit = computeGstinCheckDigit(first14);
  return normalized[14] === expectedCheckDigit;
}

/**
 * Validates that the GSTIN's state code prefix matches an expected state code or abbreviation
 */
export function validateGstinState(gstin: string, expectedStateCodeOrAbbr: string): boolean {
  if (!gstin || gstin.length < 2 || !expectedStateCodeOrAbbr) return false;
  const gstinState = gstin.trim().toUpperCase().substring(0, 2);
  const normalizedExpected = normalizeStateCode(expectedStateCodeOrAbbr);
  if (!normalizedExpected) return false;
  return gstinState === normalizedExpected;
}

/**
 * Full GSTIN verification result contract
 */
export interface GstinValidationResult {
  isValid: boolean;
  gstin?: string;
  stateCode?: string;
  stateName?: string;
  pan?: string;
  error?: string;
}

/**
 * Comprehensive GSTIN validator: format + state check + checksum
 */
export function validateGstin(gstin: string, expectedStateCodeOrAbbr?: string): GstinValidationResult {
  if (!gstin || typeof gstin !== 'string') {
    return { isValid: false, error: 'GSTIN is required' };
  }

  const normalized = gstin.trim().toUpperCase();

  if (normalized.length !== 15) {
    return {
      isValid: false,
      error: `GSTIN must be exactly 15 characters long (received ${normalized.length})`,
    };
  }

  if (!GSTIN_REGEX.test(normalized)) {
    return {
      isValid: false,
      error: 'Invalid GSTIN format. Expected format: 2-digit state code + 10-char PAN + 1 entity + Z + 1 checksum',
    };
  }

  const stateCode = normalized.substring(0, 2);
  const stateMeta = GST_STATE_CODE_MAP[stateCode];
  if (!stateMeta) {
    return {
      isValid: false,
      error: `Invalid GST state code '${stateCode}'. Must be a valid Indian state or UT code.`,
    };
  }

  if (expectedStateCodeOrAbbr) {
    const expectedCode = normalizeStateCode(expectedStateCodeOrAbbr);
    if (!expectedCode || stateCode !== expectedCode) {
      return {
        isValid: false,
        stateCode,
        error: `GSTIN state code '${stateCode}' does not match expected state '${expectedStateCodeOrAbbr}' (${expectedCode || 'unknown'}).`,
      };
    }
  }

  const computedChecksum = computeGstinCheckDigit(normalized.substring(0, 14));
  if (normalized[14] !== computedChecksum) {
    return {
      isValid: false,
      stateCode,
      error: `GSTIN checksum mismatch. Character 15 is '${normalized[14]}', expected '${computedChecksum}'.`,
    };
  }

  const pan = normalized.substring(2, 12);

  return {
    isValid: true,
    gstin: normalized,
    stateCode,
    stateName: stateMeta.name,
    pan,
  };
}
