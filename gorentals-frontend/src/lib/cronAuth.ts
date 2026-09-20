import crypto from 'crypto';

/**
 * Validates CRON_SECRET from Authorization (Bearer) header or x-cron-secret header
 * using constant-time SHA-256 digest comparison to prevent timing side-channel attacks (SEC-09)
 * and eliminate length disclosure timing differences.
 *
 * Fails closed if CRON_SECRET is unconfigured in the environment.
 */
export function verifyCronSecret(req: Request): boolean {
  const expectedSecret = process.env.CRON_SECRET?.trim();

  // Strictly fail closed if the secret is unconfigured
  if (!expectedSecret) {
    console.error('[CRITICAL_SECURITY] CRON_SECRET is unconfigured in the environment. Request blocked.');
    return false;
  }

  const authHeader = req.headers.get('Authorization') || req.headers.get('authorization');
  let provided = '';

  if (authHeader) {
    if (authHeader.startsWith('Bearer ')) {
      provided = authHeader.substring(7).trim();
    } else {
      provided = authHeader.trim();
    }
  } else {
    provided = req.headers.get('x-cron-secret')?.trim() || '';
  }

  if (!provided) {
    return false;
  }

  // Digest both secrets with SHA-256 before comparison so both buffers are always
  // exactly 32 bytes long, preventing any timing leaks based on secret length.
  const providedHash = crypto.createHash('sha256').update(provided, 'utf8').digest();
  const expectedHash = crypto.createHash('sha256').update(expectedSecret, 'utf8').digest();

  return crypto.timingSafeEqual(providedHash, expectedHash);
}
