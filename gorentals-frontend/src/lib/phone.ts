/**
 * Normalizes Indian mobile numbers to +91XXXXXXXXXX and rejects invalid phone inputs.
 */
export function normalizeAndValidatePhone(raw: string): string {
  const trimmed = (raw || '').trim();
  if (!trimmed) {
    throw new Error('Phone number is required.');
  }

  const digits = trimmed.replace(/\D/g, '');
  let local10 = digits;

  if (digits.length === 12 && digits.startsWith('91')) {
    local10 = digits.slice(2);
  } else if (digits.length === 11 && digits.startsWith('0')) {
    local10 = digits.slice(1);
  }

  if (!/^[6-9]\d{9}$/.test(local10)) {
    throw new Error('Please enter a valid 10-digit Indian mobile number.');
  }

  return `+91${local10}`;
}
