'use server';

import { getLightweightUser } from '@/lib/auth';
import { createClient } from '@supabase/supabase-js';
import { revalidatePath } from 'next/cache';

function getSupabaseAdminClient() {
  const supabaseUrl = process.env.NEXT_PUBLIC_SUPABASE_URL!;
  const supabaseKey = process.env.SUPABASE_SERVICE_ROLE_KEY;
  if (!supabaseKey) {
    throw new Error('CRITICAL CONFIGURATION ERROR: SUPABASE_SERVICE_ROLE_KEY environment secret is missing.');
  }
  return createClient(supabaseUrl, supabaseKey);
}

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

    // Verify actor in database
    const { data: dbActor, error: actorErr } = await supabaseAdmin
      .from('users')
      .select('id, user_type')
      .eq('id', actor.id)
      .maybeSingle();

    if (actorErr || !dbActor) {
      throw new Error('Access Denied: Inadequate administrative clearing permissions.');
    }

    const verifiedRole = (dbActor.user_type || '').replace(/^ROLE_/, '').toUpperCase();
    if (verifiedRole !== 'ADMIN' && verifiedRole !== 'SUPER_ADMIN') {
      throw new Error('Access Denied: Inadequate administrative clearing permissions.');
    }

    const cleanEmail = payload.email.trim().toLowerCase();
    if (!cleanEmail) {
      return { success: false, error: 'A valid email destination address is required.' };
    }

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
        admin_email: actor.email || 'admin@gorentals.com',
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
