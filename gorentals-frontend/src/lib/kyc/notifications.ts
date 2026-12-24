// src/lib/kyc/notifications.ts
// Centralized notification dispatcher for owner KYC lifecycle events.
// Inserts append-only in-app notifications and reports each channel outcome honestly.

import { getSupabaseAdminClient } from '@/lib/supabase-admin';

export type KycNotificationEvent =
  | 'SUBMITTED'
  | 'APPROVED'
  | 'CHANGES_REQUESTED'
  | 'REJECTED';

export interface NotificationChannelResult {
  ok: boolean;
  status: 'persisted' | 'accepted' | 'skipped' | 'sunk' | 'failed';
  id?: string;
  httpStatus?: number;
  retryable: boolean;
  error?: string;
}

export interface DispatchKycNotificationResult {
  success: boolean;
  notificationId?: string;
  error?: string;
  channels: {
    inApp: NotificationChannelResult;
    email: NotificationChannelResult;
  };
}

interface DispatchKycNotificationParams {
  userId: string;
  event: KycNotificationEvent;
  note?: string | null;
  storeName?: string | null;
  ownerEmail?: string | null;
}

function isRetryableHttpStatus(status: number): boolean {
  return status === 408 || status === 429 || status >= 500;
}

export async function dispatchKycEventNotification({
  userId,
  event,
  note,
  storeName,
  ownerEmail,
}: DispatchKycNotificationParams): Promise<DispatchKycNotificationResult> {
  const inApp: NotificationChannelResult = {
    ok: false,
    status: 'failed',
    retryable: false,
  };
  const email: NotificationChannelResult = {
    ok: true,
    status: 'skipped',
    retryable: false,
  };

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

    // 1. Insert In-App Notification and inspect error independently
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

    if (notifErr || !inserted?.id) {
      inApp.ok = false;
      inApp.status = 'failed';
      inApp.retryable = true;
      inApp.error = notifErr?.message || 'In-app notification insert did not return an id';
      console.warn('[dispatchKycEventNotification] In-app notification write failed:', inApp.error);
    } else {
      inApp.ok = true;
      inApp.status = 'persisted';
      inApp.id = inserted.id;
    }

    // 2. Send Transactional Email via Resend (sink in explicit sink mode; HTTP 201 = accepted only)
    const resendKey = process.env.RESEND_API_KEY?.trim();
    const sinkEnabled = process.env.EMAIL_SINK_MODE === 'true';

    if (ownerEmail) {
      if (sinkEnabled) {
        email.ok = true;
        email.status = 'sunk';
        email.retryable = false;
      } else if (!resendKey) {
        email.ok = false;
        email.status = 'skipped';
        email.retryable = false;
        email.error = 'RESEND_API_KEY not configured';
      } else {
        try {
          const emailRes = await fetch('https://api.resend.com/emails', {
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

          email.httpStatus = emailRes.status;
          if (emailRes.ok) {
            const payload = await emailRes.json().catch(() => null);
            email.ok = true;
            // HTTP 200/201 means accepted by provider, not final inbox delivery
            email.status = 'accepted';
            email.id = typeof payload?.id === 'string' ? payload.id : undefined;
            email.retryable = false;
          } else {
            email.ok = false;
            email.status = 'failed';
            email.retryable = isRetryableHttpStatus(emailRes.status);
            email.error = `Email provider returned HTTP ${emailRes.status}`;
            console.warn('[dispatchKycEventNotification] Resend email dispatch failed:', email.error);
          }
        } catch (emailErr) {
          email.ok = false;
          email.status = 'failed';
          email.retryable = true;
          email.error = emailErr instanceof Error ? emailErr.message : 'Email transport failure';
          console.warn('[dispatchKycEventNotification] Resend email dispatch note:', email.error);
        }
      }
    }

    const overallSuccess = inApp.ok && email.ok;
    const errors = [
      !inApp.ok ? `inApp: ${inApp.error || 'failed'}` : null,
      !email.ok ? `email: ${email.error || 'failed'}` : null,
    ].filter(Boolean);

    return {
      success: overallSuccess,
      notificationId: inApp.id,
      error: errors.length > 0 ? errors.join('; ') : undefined,
      channels: { inApp, email },
    };
  } catch (err: unknown) {
    const message = err instanceof Error ? err.message : 'Notification error';
    console.error('[dispatchKycEventNotification] Unexpected error:', message);
    return {
      success: false,
      error: message,
      channels: {
        inApp: { ...inApp, error: inApp.error || message, retryable: true },
        email,
      },
    };
  }
}
