import { supabase } from '@/lib/supabase';

/**
 * Uploads a file to Supabase Storage
 */
const ALLOWED_IMAGE_TYPES = ['image/jpeg', 'image/png', 'image/webp', 'image/avif'];
const ALLOWED_KYC_TYPES = ['image/jpeg', 'image/png', 'application/pdf'];
const MAX_IMAGE_SIZE = 5 * 1024 * 1024;   // 5MB
const MAX_KYC_SIZE   = 10 * 1024 * 1024;  // 10MB

/**
 * Uploads a file to Supabase Storage with size and MIME validation
 */
export async function uploadFile(
  file: File,
  bucket: string,
  path: string,
  options: { type: 'image' | 'kyc' } = { type: 'image' }
): Promise<string> {
  const allowedTypes = options.type === 'kyc' ? ALLOWED_KYC_TYPES : ALLOWED_IMAGE_TYPES;
  const maxSize = options.type === 'kyc' ? MAX_KYC_SIZE : MAX_IMAGE_SIZE;

  // 1. MIME type check
  if (!allowedTypes.includes(file.type)) {
    throw new Error(`File type ${file.type} not allowed`);
  }

  // 2. Size check
  if (file.size > maxSize) {
    throw new Error(`File too large (max ${maxSize / 1024 / 1024}MB)`);
  }

  // 3. Magic bytes verification (first 4 bytes)
  const buffer = await file.arrayBuffer();
  const bytes = new Uint8Array(buffer).slice(0, 4);
  const hex = Array.from(bytes).map(b => b.toString(16).padStart(2, '0')).join('');
  const MAGIC: Record<string, string[]> = {
    'image/jpeg': ['ffd8ffe0', 'ffd8ffe1', 'ffd8ffdb', 'ffd8ffee'],
    'image/png':  ['89504e47'],
    'image/webp': ['52494646'],
    'image/avif': ['0000001c', '00000020', '00000018', '00000028'],
    'application/pdf': ['25504446'],
  };
  const validMagic = MAGIC[file.type]?.some(m => hex.startsWith(m));
  if (!validMagic) {
    throw new Error('File content does not match declared type (invalid signature)');
  }

  // 4. Sanitize filename/path
  const safePath = path.replace(/[^a-zA-Z0-9._\/\-]/g, '_');

  const supabaseUrl = process.env.NEXT_PUBLIC_SUPABASE_URL;
  const isPlaceholder = !supabaseUrl || supabaseUrl.includes('placeholder.supabase.co');

  if (isPlaceholder) {
    console.warn("Supabase URL is placeholder. Falling back to local offline placeholder images.");
    throw new Error("Supabase storage is offline (placeholder URL detected)");
  }

  const { error } = await supabase.storage
    .from(bucket)
    .upload(safePath, file, {
      cacheControl: '3600',
      upsert: true,
    });

  if (error) {
    console.error('Supabase upload error:', error);
    throw error;
  }

  const { data: urlData } = supabase.storage
    .from(bucket)
    .getPublicUrl(safePath);

  return urlData.publicUrl;
}

export async function deleteFile(bucket: string, path: string) {
  const supabaseUrl = process.env.NEXT_PUBLIC_SUPABASE_URL;
  if (!supabaseUrl || supabaseUrl.includes('placeholder.supabase.co')) {
    console.warn("Supabase URL is placeholder. Skipping file deletion.");
    return;
  }

  const { error } = await supabase.storage.from(bucket).remove([path]);
  if (error) {
    console.error('Supabase delete error:', error);
  }
}

