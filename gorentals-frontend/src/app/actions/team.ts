'use server';

import { getLightweightUser } from '@/lib/auth';
import { getSupabaseAdminClient } from '@/lib/supabase';
import { revalidatePath } from 'next/cache';
import { z } from 'zod';

const inviteTeamMemberSchema = z.object({
  email: z.string().trim().email('A valid email destination address is required.'),
  role: z.enum(['ADMIN', 'SUPER_ADMIN']),
});

export interface InviteTeamMemberInput {
  email: string;
  role: 'ADMIN' | 'SUPER_ADMIN';
}

export async function inviteTeamMemberAction(payload: InviteTeamMemberInput) {
  try {
    // 1. Enforce absolute role-based access validation checks on the server boundary
    const actor = await getLightweightUser();
    if (!actor || !['ADMIN', 'SUPER_ADMIN'].includes(actor.role)) {
      throw new Error('Access Denied: Inadequate administrative clearing permissions.');
    }

    const supabaseAdmin = getSupabaseAdminClient();

    const parsed = inviteTeamMemberSchema.safeParse(payload);
    if (!parsed.success) {
      return { success: false, error: parsed.error.issues[0]?.message || 'Invalid invitation payload.' };
    }
    const validPayload = parsed.data;

    // Verify actor in database (including is_active status)
    const { data: dbActor, error: actorErr } = await supabaseAdmin
      .from('users')
      .select('id, user_type, is_active')
      .eq('id', actor.id)
      .maybeSingle();

    if (actorErr || !dbActor || dbActor.is_active === false || dbActor.is_active === null) {
      throw new Error('Access Denied: Inadequate administrative clearing permissions.');
    }

    const verifiedRole = (dbActor.user_type || '').replace(/^ROLE_/, '').toUpperCase();
    if (verifiedRole !== 'ADMIN' && verifiedRole !== 'SUPER_ADMIN') {
      throw new Error('Access Denied: Inadequate administrative clearing permissions.');
    }

    // Privilege Escalation Guard: Only SUPER_ADMIN can invite another SUPER_ADMIN
    if (validPayload.role === 'SUPER_ADMIN' && verifiedRole !== 'SUPER_ADMIN') {
      return { success: false, error: 'Access Denied: Only Super Administrators can invite or provision Super Admin members.' };
    }

    const cleanEmail = validPayload.email.toLowerCase();

    // 2. Dispatch invitation via the high-privilege service client context
    const { data: inviteData, error: inviteError } = await supabaseAdmin.auth.admin.inviteUserByEmail(cleanEmail, {
      redirectTo: 'https://www.gorentls.com/auth/callback',
      data: { 
        user_type: payload.role,
        fullName: 'Invited Team Member'
      }
    });

    if (inviteError) {
      console.error('[TEAM INVITE MUTATION FAULT] Supabase Auth API dropped:', inviteError.message);
      return { success: false, error: inviteError.message };
    }

    // Set server-controlled app_metadata on the invited user
    if (inviteData.user?.id) {
      await supabaseAdmin.auth.admin.updateUserById(inviteData.user.id, {
        app_metadata: {
          user_type: payload.role,
          role: payload.role
        }
      });
    }

    // 3. Write a permanent accountability trail entry into our immutable audit system table
    const { error: logError } = await supabaseAdmin
      .from('admin_audit_logs')
      .insert({
        admin_user_id: actor.id,
        admin_email: actor.email || 'admin@gorentls.com',
        action: 'TEAM_INVITE',
        entity_type: 'users',
        entity_id: inviteData.user?.id,
        description: `Successfully generated administrative workspace invite for ${cleanEmail} with permission tier: ${payload.role}`,
        created_at: new Date().toISOString()
      });

    if (logError) {
      console.error('[AUDIT SUBSYSTEM LOG EXCEPTION] Writing trace log dropped:', logError.message);
    }

    revalidatePath('/admin/team');
    return { success: true };
  } catch (err: any) {
    return { success: false, error: err.message || 'An unhandled operational crash occurred during provisioning.' };
  }
}
