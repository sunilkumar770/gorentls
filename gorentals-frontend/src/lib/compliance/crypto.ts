// src/lib/compliance/crypto.ts
// Server-only Field-Level Encryption & Blind Indexing for Sensitive PII (PAN, Bank Accounts)
// Algorithm: AES-256-GCM + HMAC-SHA256 Blind Index + Last4 Extraction

import crypto from 'crypto';
import type { EncryptedFieldResult } from './types';

const ENCRYPTION_VERSION = 'v1';
const IV_LENGTH_BYTES = 12; // 96-bit nonce standard for AES-GCM
const AUTH_TAG_LENGTH_BYTES = 16; // 128-bit authentication tag

/**
 * Derives a consistent 32-byte encryption key from the environment secret.
 * Enforces server-only execution (blocks browser window context).
 */
function getMasterKey(): Buffer {
  if (typeof window !== 'undefined' && process.env.NODE_ENV !== 'test') {
    throw new Error('[CRITICAL_SECURITY] Field encryption key accessed in client-side runtime. Refusing execution.');
  }

  const rawSecret =
    process.env.COMPLIANCE_ENCRYPTION_KEY ||
    process.env.FIELD_ENCRYPTION_KEY ||
    process.env.SUPABASE_FIELD_ENCRYPTION_KEY ||
    (process.env.NODE_ENV === 'test' ? 'test_compliance_encryption_key_32bytes_min_length_value!' : undefined);

  if (!rawSecret) {
    throw new Error('[CRITICAL_SECURITY] FIELD_ENCRYPTION_KEY (or COMPLIANCE_ENCRYPTION_KEY) is unconfigured in the server environment.');
  }

  // Derive fixed 256-bit key using SHA-256 over raw secret string
  return crypto.createHash('sha256').update(rawSecret).digest();
}

/**
 * Extracts the last 4 characters of a string for non-sensitive lookup display
 */
export function extractLast4(plaintext: string): string {
  if (!plaintext || typeof plaintext !== 'string') return '';
  const clean = plaintext.trim();
  if (clean.length <= 4) return clean;
  return clean.slice(-4);
}

/**
 * Computes deterministic HMAC-SHA256 blind index hash for exact-match database queries
 */
export function computeBlindIndex(plaintext: string): string {
  if (!plaintext || typeof plaintext !== 'string') return '';
  const blindKeyRaw = process.env.COMPLIANCE_BLIND_INDEX_KEY;
  const key = blindKeyRaw
    ? crypto.createHash('sha256').update(blindKeyRaw).digest()
    : getMasterKey();
  const normalized = plaintext.trim().toUpperCase();
  return crypto.createHmac('sha256', key).update(normalized).digest('hex');
}

/**
 * Encrypts sensitive plaintext (PAN, Bank Account Number) with AES-256-GCM
 * Returns { ciphertext, hash, last4 }
 */
export function encryptSensitiveField(plaintext: string): EncryptedFieldResult {
  if (!plaintext || typeof plaintext !== 'string' || !plaintext.trim()) {
    throw new Error('Cannot encrypt empty or non-string sensitive field');
  }

  const key = getMasterKey();
  const clean = plaintext.trim();
  const iv = crypto.randomBytes(IV_LENGTH_BYTES);
  const cipher = crypto.createCipheriv('aes-256-gcm', key, iv);

  let encrypted = cipher.update(clean, 'utf8', 'hex');
  encrypted += cipher.final('hex');

  const authTag = cipher.getAuthTag().toString('hex');
  const ivHex = iv.toString('hex');

  // Serialization format: enc:v1:<iv_hex>:<tag_hex>:<ciphertext_hex>
  const ciphertext = `enc:${ENCRYPTION_VERSION}:${ivHex}:${authTag}:${encrypted}`;
  const hash = computeBlindIndex(clean);
  const last4 = extractLast4(clean);

  return {
    ciphertext,
    hash,
    last4,
  };
}

/**
 * Decrypts AES-256-GCM ciphertext payload
 */
export function decryptSensitiveField(serializedCiphertext: string): string {
  if (!serializedCiphertext || typeof serializedCiphertext !== 'string') {
    throw new Error('Invalid ciphertext format');
  }

  const parts = serializedCiphertext.split(':');
  if (parts.length !== 5 || parts[0] !== 'enc' || parts[1] !== ENCRYPTION_VERSION) {
    throw new Error('Unsupported or malformed ciphertext envelope');
  }

  const [, , ivHex, authTagHex, encryptedHex] = parts;
  const key = getMasterKey();
  const iv = Buffer.from(ivHex, 'hex');
  const authTag = Buffer.from(authTagHex, 'hex');

  if (iv.length !== IV_LENGTH_BYTES || authTag.length !== AUTH_TAG_LENGTH_BYTES) {
    throw new Error('Invalid IV or Auth Tag length in ciphertext envelope');
  }

  const decipher = crypto.createDecipheriv('aes-256-gcm', key, iv);
  decipher.setAuthTag(authTag);

  let decrypted = decipher.update(encryptedHex, 'hex', 'utf8');
  decrypted += decipher.final('utf8');

  return decrypted;
}
