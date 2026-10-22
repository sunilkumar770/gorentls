// src/lib/kyc/notifications.ts
// Centralized notification dispatcher for owner KYC lifecycle events.
// Inserts append-only in-app notifications and sends transactional emails.

import { getSupabaseAdminClient } from '@/lib/supabase-admin';

export type KycNotificationEvent =
  | 'SUBMITTED'
  | 'APPROVED'
  | 'CHANGES_REQUESTED'
  | 'REJECTED';

interface DispatchKycNotificationParams {
  userId: string;
  event: KycNotificationEvent;
  note?: string | null;
  storeName?: string | null;
  ownerEmail?: string | null;
}

export async function dispatchKycEventNotification({
  userId,
  event,
  note,
  storeName,
  ownerEmail,
}: DispatchKycNotificationParams): Promise<{ success: boolean; notificationId?: string; error?: string }> {
  try {
    const admin = getSupabaseAdminClient();

    let title = '';
    let message = '';
    let emailSubject = '';
    let emailBody = '';

    const effectiveStore = storeName ? ` for "${storeName}"` : '';

    switch (event) {
      case 'SUBMITTED':
        title = 'Store KYC Submitted';
        message = `Your store KYC application${effectiveStore} is under compliance review (usually 24–48 hours).`;
        emailSubject = 'GoRentls: Store KYC Application Received';
        emailBody = `Hello,\n\nWe have successfully received your store KYC application${effectiveStore}. Our compliance team is verifying your records.\n\nYou can track status directly on your dashboard: https://www.gorentls.com/dashboard\n\nBest regards,\nGoRentls Compliance Team`;
        break;

      case 'APPROVED':
        title = 'Store KYC Verified!';
        message = `Congratulations! Your store${effectiveStore} is certified. Instant bookings and automated UPI payouts are now unlocked.`;
        emailSubject = 'GoRentls: Store KYC Approved & Verified';
        emailBody = `Congratulations!\n\nYour store${effectiveStore} has been officially approved and verified by GoRentls.\n\nYour listings are now live and eligible for automated instant bookings and daily payouts.\n\nVisit your dashboard: https://www.gorentls.com/dashboard\n\nGoRentls Team`;
        break;

      case 'CHANGES_REQUESTED':
        title = 'KYC Updates Requested';
        message = note
          ? `Compliance reviewer remarks: "${note}". Click to update and resubmit.`
          : `Revisions requested for your store KYC${effectiveStore}. Please review remarks and update.`;
        emailSubject = 'GoRentls: Updates Required for Store KYC';
        emailBody = `Hello,\n\nOur compliance team reviewed your store KYC application${effectiveStore} and requested revisions:\n\n"${note || 'Please review your document uploads or business details.'}"\n\nPlease update your application here: https://www.gorentls.com/dashboard/kyc\n\nGoRentls Compliance Team`;
        break;

      case 'REJECTED':
        title = 'KYC Verification Declined';
        message = note
          ? `Reason: "${note}". Contact support if you believe this is in error.`
          : `Your store KYC application${effectiveStore} could not be approved.`;
        emailSubject = 'GoRentls: Store KYC Application Status';
        emailBody = `Hello,\n\nWe regret to inform you that your store KYC application${effectiveStore} could not be approved at this time.\n\nReason: "${note || 'Document verification requirements could not be satisfied.'}"\n\nIf you have questions, please reach out to support@gorentls.com.\n\nGoRentls Team`;
        break;
    }

    // 1. Insert In-App Notification (Always execute)
    const { data: inserted, error: notifErr } = await admin
      .from('notifications')
      .insert({
        user_id: userId,
        title,
        message,
        type: 'COMPLIANCE',
        is_read: false,
        created_at: new Date().toISOString(),
      })
      .select('id')
      .single();

    if (notifErr) {
      console.warn('[dispatchKycEventNotification] In-app notification write warning:', notifErr.message);
    }

    // 2. Send Transactional Email via Resend if RESEND_API_KEY is configured
    const resendKey = process.env.RESEND_API_KEY;
    if (resendKey && ownerEmail) {
      try {
        await fetch('https://api.resend.com/emails', {
          method: 'POST',
          headers: {
            'Content-Type': 'application/json',
            Authorization: `Bearer ${resendKey}`,
          },
          body: JSON.stringify({
            from: 'GoRentls Compliance <notifications@gorentls.com>',
            to: [ownerEmail],
            subject: emailSubject,
            text: emailBody,
          }),
        });
      } catch (emailErr) {
        console.warn('[dispatchKycEventNotification] Resend email dispatch note:', emailErr);
      }
    }

    return {
      success: true,
      notificationId: inserted?.id,
    };
  } catch (err: any) {
    console.error('[dispatchKycEventNotification] Unexpected error:', err);
    return { success: false, error: err?.message || 'Notification error' };
  }
}
