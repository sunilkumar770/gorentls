import { supabase } from '@/lib/supabase';
import type { Profile } from '@/types';
import { buildProfile } from '@/services/auth';

export async function getProfile(): Promise<Profile> {
  const { data: { user } } = await supabase.auth.getUser();
  if (!user) throw new Error('Not authenticated');

  const { data, error } = await supabase
    .from('users')
    .select('id, email, full_name, phone, user_type, is_active, created_at, updated_at, user_profiles(*)')
    .eq('id', user.id)
    .single();
  if (error) throw error;
  return buildProfile(data);
}

export async function updateProfile(
  updates: Partial<Omit<Profile, 'id' | 'createdAt' | 'updatedAt' | 'role'>>,
): Promise<Profile> {
  const { updateProfileAction } = await import('@/app/actions/profile');
  const result = await updateProfileAction(updates as Record<string, unknown>);
  if (!result.success || !result.profile) {
    throw new Error(result.error || 'Failed to update profile.');
  }
  return result.profile;
}

export async function uploadAvatar(file: File): Promise<{ avatarUrl: string }> {
  const { data: { user } } = await supabase.auth.getUser();
  if (!user) throw new Error('Not authenticated');

  const ext = file.name.split('.').pop();
  const path = `avatars/${user.id}/avatar.${ext}`;

  const { error: uploadError } = await supabase.storage
    .from('gorentals-assets')
    .upload(path, file, { upsert: true });
  if (uploadError) throw uploadError;

  const { data: { publicUrl } } = supabase.storage
    .from('gorentals-assets')
    .getPublicUrl(path);

  const { updateProfileAction } = await import('@/app/actions/profile');
  const res = await updateProfileAction({ profilePicture: publicUrl });
  if (!res.success) {
    throw new Error(res.error || 'Failed to save avatar URL.');
  }

  return { avatarUrl: publicUrl };
}

export async function getUserById(userId: string): Promise<Profile> {
  const { data, error } = await supabase
    .from('users')
    .select('id, email, full_name, phone, user_type, is_active, created_at, updated_at, user_profiles(*)')
    .eq('id', userId)
    .single();
  if (error) throw error;
  return buildProfile(data);
}

export async function submitKYC(data: {
  documentType: string;
  idNumber: string;
  documentUrl: string;
}): Promise<Profile> {
  const { data: { user } } = await supabase.auth.getUser();
  if (!user) throw new Error('Not authenticated');

  const { error } = await supabase
    .from('user_profiles')
    .update({
      kyc_document_type: data.documentType,
      kyc_document_id: data.idNumber,
      kyc_document_url: data.documentUrl,
      kyc_status: 'SUBMITTED',
    })
    .eq('user_id', user.id);
  if (error) throw error;

  return getProfile();
}
