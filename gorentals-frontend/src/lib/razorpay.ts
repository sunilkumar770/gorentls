// src/lib/razorpay.ts
import Razorpay from 'razorpay';

export function getRazorpayKeys() {
  let keyId = process.env.NEXT_PUBLIC_RAZORPAY_KEY_ID;
  let keySecret = process.env.RAZORPAY_KEY_SECRET;
  
  if (!keyId) {
    throw new Error('NEXT_PUBLIC_RAZORPAY_KEY_ID environment variable is not set');
  }
  if (!keySecret) {
    throw new Error('RAZORPAY_KEY_SECRET environment variable is not set');
  }

  // Clean trailing carriage returns, newlines, and literal '\n' strings
  keyId = keyId.trim().replace(/\\n/g, '').replace(/\\r/g, '');
  keySecret = keySecret.trim().replace(/\\n/g, '').replace(/\\r/g, '');

  // Hardening: Verify format to prevent silent truncated key configurations
  if (keyId !== 'rzp_test_demo') {
    if (!keyId.startsWith('rzp_test_') && !keyId.startsWith('rzp_live_')) {
      throw new Error('NEXT_PUBLIC_RAZORPAY_KEY_ID must start with "rzp_test_" or "rzp_live_"');
    }
    if (keyId.length !== 23) {
      throw new Error(`NEXT_PUBLIC_RAZORPAY_KEY_ID must be exactly 23 characters long. Detected: ${keyId} (Length: ${keyId.length})`);
    }
    if (keySecret.length !== 24) {
      throw new Error(`RAZORPAY_KEY_SECRET must be exactly 24 characters long. Detected length: ${keySecret.length}`);
    }
  }
  
  return { keyId, keySecret };
}

export function getRazorpayClient() {
  const { keyId, keySecret } = getRazorpayKeys();
  return new Razorpay({
    key_id: keyId,
    key_secret: keySecret
  });
}
