import { supabase } from '@/lib/supabase';

/**
 * Resolves an evidence image reference to a displayable URL.
 * Handles both legacy full URLs (http/https) and modern relative storage keys.
 *
 * @param urlOrPath - An absolute HTTP(S) URL or a relative storage path (e.g. 'booking-id/file.jpg')
 * @param expiresIn - TTL in seconds for signed URLs (default 3600 seconds)
 * @returns A promise resolving to a valid image URL for rendering
 */
export async function resolveEvidenceImageUrl(
  urlOrPath: string | null | undefined,
  expiresIn = 3600
): Promise<string> {
  if (!urlOrPath) return '';

  // Dual-format support: Legacy records store full public URLs
  if (urlOrPath.startsWith('http://') || urlOrPath.startsWith('https://')) {
    return urlOrPath;
  }

  // Modern records store relative paths in the 'rentals-evidence' bucket
  try {
    const { data, error } = await supabase.storage
      .from('rentals-evidence')
      .createSignedUrl(urlOrPath, expiresIn);

    if (error || !data?.signedUrl) {
      console.warn('[resolveEvidenceImageUrl] Failed to create signed URL:', error);
      return '';
    }

    return data.signedUrl;
  } catch (err) {
    console.error('[resolveEvidenceImageUrl] Exception creating signed URL:', err);
    return '';
  }
}

/**
 * Resolves an array of evidence image paths/URLs in parallel.
 */
export async function resolveEvidenceImageUrls(
  urlsOrPaths: (string | null | undefined)[],
  expiresIn = 3600
): Promise<string[]> {
  if (!Array.isArray(urlsOrPaths)) return [];
  const promises = urlsOrPaths
    .filter((p): p is string => Boolean(p && typeof p === 'string'))
    .map((p) => resolveEvidenceImageUrl(p, expiresIn));
  return Promise.all(promises);
}

// Aliases for compatibility
export const getEvidenceImageUrl = resolveEvidenceImageUrl;
export const getEvidenceImageUrls = resolveEvidenceImageUrls;
