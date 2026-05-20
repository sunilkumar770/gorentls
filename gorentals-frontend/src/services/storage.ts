import { supabase } from '@/lib/supabase';

/**
 * Uploads a file to Supabase Storage
 */
export async function uploadFile(
  file: File,
  bucket: string,
  path: string,
  timeoutMs: number = 30000 // 30s default timeout
): Promise<string> {
  const supabaseUrl = process.env.NEXT_PUBLIC_SUPABASE_URL;
  const isPlaceholder = !supabaseUrl || supabaseUrl.includes('placeholder.supabase.co');

  if (isPlaceholder) {
    console.warn("Supabase URL is placeholder. Falling back to local offline placeholder images.");
    // Throw error to trigger the frontend's preview fallback mechanism
    throw new Error("Supabase storage is offline (placeholder URL detected)");
  }

  const { error } = await supabase.storage
    .from(bucket)
    .upload(path, file, {
      cacheControl: '3600',
      upsert: true,
    });

  if (error) {
    console.error('Supabase upload error:', error);
    throw error;
  }

  const { data: urlData } = supabase.storage
    .from(bucket)
    .getPublicUrl(path);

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

