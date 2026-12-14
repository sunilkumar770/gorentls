"use client";

import { useState, useRef } from "react";
import { toast } from "react-hot-toast";
import { supabase } from "@/lib/supabase";
import { Scan, Image as ImageIcon, Trash2, CheckCircle2, Loader2, AlertCircle } from "lucide-react";
import { cn } from "@/lib/utils";

interface PhotoEvidenceUploaderProps {
  bookingId: string;
  type: "handover" | "return";
  onUploadComplete: (urls: string[]) => void;
  maxPhotos?: number;
}

interface UploadingPhoto {
  id: string;
  file: File;
  previewUrl: string;
  progress: number;
  url?: string;
  error?: string;
}

export function PhotoEvidenceUploader({
  bookingId,
  type,
  onUploadComplete,
  maxPhotos = 4,
}: PhotoEvidenceUploaderProps) {
  const [photos, setPhotos] = useState<UploadingPhoto[]>([]);
  const [isUploading, setIsUploading] = useState(false);
  const fileInputRef = useRef<HTMLInputElement>(null);
  const captureInputRef = useRef<HTMLInputElement>(null);

  const MAX_EVIDENCE_BYTES = 5 * 1024 * 1024;
  const ALLOWED_EVIDENCE_MIME = ['image/jpeg', 'image/png', 'image/webp'];

  const processFiles = (files: FileList) => {
    const newPhotos: UploadingPhoto[] = [];
    const remainingSlots = maxPhotos - photos.length;

    for (let i = 0; i < Math.min(files.length, remainingSlots); i++) {
      const file = files[i];
      if (!ALLOWED_EVIDENCE_MIME.includes(file.type)) {
        toast.error(`${file.name}: Only JPEG, PNG, and WebP photos are allowed.`);
        continue;
      }
      if (file.size > MAX_EVIDENCE_BYTES) {
        toast.error(`${file.name}: File must be under 5MB.`);
        continue;
      }
      newPhotos.push({
        id: (typeof crypto !== 'undefined' && crypto.randomUUID) ? crypto.randomUUID() : Math.random().toString(36).substring(2, 15),
        file,
        previewUrl: URL.createObjectURL(file),
        progress: 0,
      });
    }

    if (newPhotos.length > 0) {
      setPhotos((prev) => [...prev, ...newPhotos]);
    }
  };

  const handleFileChange = (e: React.ChangeEvent<HTMLInputElement>) => {
    if (e.target.files) processFiles(e.target.files);
    e.target.value = '';
  };

  const triggerFileSelect = () => fileInputRef.current?.click();
  const triggerCapture = () => captureInputRef.current?.click();

  const removePhoto = (id: string) => {
    setPhotos((prev) => {
      const target = prev.find((p) => p.id === id);
      if (target) URL.revokeObjectURL(target.previewUrl);
      return prev.filter((p) => p.id !== id);
    });
  };

  const uploadPhotos = async () => {
    if (photos.length === 0 || isUploading) return;
    setIsUploading(true);

    const uploadedUrls: string[] = [];
    const updatedPhotos = [...photos];

    for (let i = 0; i < updatedPhotos.length; i++) {
      const photo = updatedPhotos[i];
      if (photo.url) {
        uploadedUrls.push(photo.url);
        continue;
      }

      photo.error = undefined;
      setPhotos([...updatedPhotos]);

      try {
        const fileExt = photo.file.name.split('.').pop()?.toLowerCase() || 'jpg';
        const fileName = `${bookingId}/${type}/${photo.id}.${fileExt}`;

        // Upload strictly to private 'rentals-evidence' bucket (never fall back to public bucket)
        const { error: uploadError } = await supabase.storage
          .from('rentals-evidence')
          .upload(fileName, photo.file, {
            cacheControl: '3600',
            upsert: true,
          });

        if (uploadError) {
          throw uploadError;
        }

        // Modern evidence storage stores relative paths rather than public URLs
        photo.url = fileName;
        photo.progress = 100;
        uploadedUrls.push(fileName);
      } catch (err: any) {
        console.error(`[PhotoEvidenceUploader] Upload failed for ${photo.file.name}:`, err);
        const msg = err?.message || `Failed to upload ${photo.file.name}`;
        photo.error = msg;
        toast.error(msg);
      }

      // Update state for progress rendering
      setPhotos([...updatedPhotos]);
    }

    setIsUploading(false);
    
    // Check if at least one photo uploaded successfully
    const successUrls = updatedPhotos.filter((p) => p.url).map((p) => p.url!);
    if (successUrls.length > 0) {
      onUploadComplete(successUrls);
    }
  };
  return (
    <div className="space-y-4">
      {/* 1. Add Photo buttons */}
      <div className="flex gap-3">
        <button
          type="button"
          onClick={triggerCapture}
          disabled={photos.length >= maxPhotos || isUploading}
          className="flex-1 flex flex-col items-center justify-center py-4 bg-surface-base hover:bg-surface-subtle active:scale-[0.98] transition-all rounded-2xl border border-border-subtle text-text-primary shadow-sm disabled:opacity-50 disabled:scale-100"
        >
          <Scan className="h-6 w-6 text-brand-600 dark:text-brand-400 mb-2" />
          <span className="text-xs font-bold">Take Photo</span>
        </button>

        <button
          type="button"
          onClick={triggerFileSelect}
          disabled={photos.length >= maxPhotos || isUploading}
          className="flex-1 flex flex-col items-center justify-center py-4 bg-surface-base hover:bg-surface-subtle active:scale-[0.98] transition-all rounded-2xl border border-border-subtle text-text-primary shadow-sm disabled:opacity-50 disabled:scale-100"
        >
          <ImageIcon className="h-6 w-6 text-brand-600 dark:text-brand-400 mb-2" />
          <span className="text-xs font-bold">Upload Gallery</span>
        </button>
      </div>

      {/* Hidden inputs */}
      <input
        ref={fileInputRef}
        type="file"
        multiple
        accept="image/jpeg,image/png,image/webp"
        onChange={handleFileChange}
        className="hidden"
      />
      <input
        ref={captureInputRef}
        type="file"
        accept="image/jpeg,image/png,image/webp"
        capture="environment"
        onChange={handleFileChange}
        className="hidden"
      />

      {/* 2. Photo Grid Previews */}
      {photos.length > 0 && (
        <div className="grid grid-cols-2 gap-3">
          {photos.map((photo) => (
            <div
              key={photo.id}
              className="relative aspect-video rounded-xl overflow-hidden bg-black/5 dark:bg-white/5 border border-border-subtle shadow-sm"
            >
              <img
                src={photo.previewUrl}
                alt="Vehicle condition evidence preview"
                className="w-full h-full object-cover"
              />

              {/* Status overlays */}
              {photo.url && (
                <div className="absolute inset-0 bg-black/40 flex items-center justify-center text-white">
                  <CheckCircle2 className="h-8 w-8 text-emerald-400" />
                </div>
              )}

              {photo.error && (
                <div className="absolute inset-0 bg-black/60 flex flex-col items-center justify-center text-white p-2 text-center">
                  <AlertCircle className="h-6 w-6 text-rose-400 mb-1" />
                  <span className="text-[10px] font-bold">Failed to upload</span>
                </div>
              )}

              {/* Progress indicator */}
              {isUploading && !photo.url && !photo.error && (
                <div className="absolute inset-0 bg-black/50 flex items-center justify-center">
                  <Loader2 className="h-6 w-6 animate-spin text-white" />
                </div>
              )}

              {/* Remove button */}
              {!isUploading && !photo.url && (
                <button
                  type="button"
                  onClick={() => removePhoto(photo.id)}
                  className="absolute top-2 right-2 p-1.5 bg-black/60 hover:bg-black/80 rounded-full text-white transition-colors"
                >
                  <Trash2 className="h-3.5 w-3.5" />
                </button>
              )}
            </div>
          ))}
        </div>
      )}

      {/* 3. Action Button */}
      {photos.length > 0 && (
        <button
          type="button"
          onClick={uploadPhotos}
          disabled={isUploading || photos.every((p) => p.url)}
          className={cn(
            "w-full py-3.5 rounded-2xl font-bold transition-all flex items-center justify-center gap-2",
            photos.every((p) => p.url)
              ? "bg-emerald-50 dark:bg-emerald-950/20 text-emerald-700 dark:text-emerald-400 cursor-default"
              : "bg-brand-600 hover:bg-brand-700 active:scale-95 text-white shadow-md shadow-brand-600/10"
          )}
        >
          {isUploading ? (
            <>
              <Loader2 className="h-4 w-4 animate-spin" />
              <span>Uploading evidence...</span>
            </>
          ) : photos.every((p) => p.url) ? (
            <>
              <CheckCircle2 className="h-4 w-4" />
              <span>All photos uploaded successfully</span>
            </>
          ) : (
            <span>Submit {photos.filter((p) => !p.url).length} Photos</span>
          )}
        </button>
      )}
    </div>
  );
}
