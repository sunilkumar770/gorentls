/**
 * Compresses an image file in the browser using HTML5 Canvas.
 * Resizes the image to a maximum dimension and reduces quality to optimize file size.
 *
 * @param file The original File object
 * @param maxDimension Maximum width or height in pixels (default: 1200)
 * @param quality Compression quality from 0.0 to 1.0 (default: 0.8)
 * @returns A promise that resolves to a new compressed File object
 */
export async function compressImage(
  file: File,
  maxDimension: number = 1200,
  quality: number = 0.8
): Promise<File> {
  // If the file is not an image or is extremely small (< 150KB), skip compression
  if (!file.type.startsWith('image/') || file.size < 150 * 1024) {
    console.log(`[ImageCompressor] Skipping compression for "${file.name}" (${(file.size / 1024).toFixed(1)}KB)`);
    return file;
  }

  return new Promise((resolve) => {
    const reader = new FileReader();
    reader.onload = (event) => {
      const img = new Image();
      img.onload = () => {
        let width = img.width;
        let height = img.height;

        // Calculate new dimensions keeping the aspect ratio
        if (width > maxDimension || height > maxDimension) {
          if (width > height) {
            height = Math.round((height * maxDimension) / width);
            width = maxDimension;
          } else {
            width = Math.round((width * maxDimension) / height);
            height = maxDimension;
          }
        }

        const canvas = document.createElement('canvas');
        canvas.width = width;
        canvas.height = height;

        const ctx = canvas.getContext('2d');
        if (!ctx) {
          console.warn('[ImageCompressor] Could not get 2D canvas context. Returning original file.');
          resolve(file); // Fallback to original file
          return;
        }

        // Draw the image onto the canvas with high smoothing
        ctx.imageSmoothingEnabled = true;
        ctx.imageSmoothingQuality = 'high';
        ctx.drawImage(img, 0, 0, width, height);

        // Convert canvas back to a compressed Blob
        canvas.toBlob(
          (blob) => {
            if (!blob) {
              console.warn('[ImageCompressor] Blob generation failed. Returning original file.');
              resolve(file); // Fallback to original file
              return;
            }

            // Create a new File from the blob
            const compressedFile = new File([blob], file.name, {
              type: 'image/jpeg',
              lastModified: Date.now(),
            });

            console.log(
              `[ImageCompressor] Compressed "${file.name}" from ${(file.size / 1024).toFixed(1)}KB to ${(compressedFile.size / 1024).toFixed(1)}KB`
            );
            resolve(compressedFile);
          },
          'image/jpeg',
          quality
        );
      };
      img.onerror = () => {
        console.warn('[ImageCompressor] Image loading failed. Returning original file.');
        resolve(file);
      };
      img.src = event.target?.result as string;
    };
    reader.onerror = () => {
      console.warn('[ImageCompressor] File reading failed. Returning original file.');
      resolve(file);
    };
    reader.readAsDataURL(file);
  });
}
