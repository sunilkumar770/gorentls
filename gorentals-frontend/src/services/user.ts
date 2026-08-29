import { supabase } from '@/lib/supabase';
import type { Profile } from '@/types';
import { buildProfile } from '@/services/auth';

export async function getProfile(): Promise<Profile> {
  const { data: { user } } = await supabase.auth.getUser();
  if (!user) throw new Error('Not authenticated');

  const { data, error } = await supabase
    .from('users')
    .select('*, user_profiles(*)')
    .eq('id', user.id)
    .single();
  if (error) throw error;
  return buildProfile(data);
}

export async function updateProfile(
  updates: Partial<Omit<Profile, 'id' | 'createdAt' | 'updatedAt' | 'role'>>,
): Promise<Profile> {
  const { data: { user } } = await supabase.auth.getUser();
  if (!user) throw new Error('Not authenticated');

  const userFields: Record<string, unknown> = {};
  const profileFields: Record<string, unknown> = {};

  if ('fullName' in updates) userFields.full_name = updates.fullName;
  if ('phone' in updates) userFields.phone = updates.phone;
  if ('profilePicture' in updates) profileFields.profile_picture = updates.profilePicture;
  if ('address' in updates) profileFields.address = updates.address;
  if ('city' in updates) profileFields.city = updates.city;
  if ('state' in updates) profileFields.state = updates.state;
  if ('pincode' in updates) profileFields.pincode = updates.pincode;
  if ('formatted_address' in updates) profileFields.formatted_address = updates.formatted_address;
  if ('place_id' in updates) profileFields.place_id = updates.place_id;
  if ('latitude' in updates) profileFields.latitude = updates.latitude;
  if ('longitude' in updates) profileFields.longitude = updates.longitude;
  if ('locality' in updates) profileFields.locality = updates.locality;
  if ('landmark' in updates) profileFields.landmark = updates.landmark;
  if ('address_source' in updates) profileFields.address_source = updates.address_source;
  if ('is_address_verified' in updates) {
    profileFields.is_address_verified = updates.is_address_verified;
    if (updates.is_address_verified) {
      profileFields.address_verified_at = new Date().toISOString();
    }
  }

  if (Object.keys(userFields).length > 0) {
    const { error } = await supabase.from('users').update(userFields).eq('id', user.id);
    if (error) throw error;
  }

  if (Object.keys(profileFields).length > 0) {
    const { error } = await supabase.from('user_profiles').update(profileFields).eq('user_id', user.id);
    if (error) throw error;
  }

  return getProfile();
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

  await supabase
    .from('user_profiles')
    .update({ profile_picture: publicUrl })
    .eq('user_id', user.id);

  return { avatarUrl: publicUrl };
}

export async function getUserById(userId: string): Promise<Profile> {
  const { data, error } = await supabase
    .from('users')
    .select('*, user_profiles(*)')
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
