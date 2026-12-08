// src/app/api/admin/kyc-approve/route.ts
import { NextResponse } from 'next/server';
import { z } from 'zod';
import { createApiHandler } from '@/lib/api/createApiHandler';
import { setupOwnerKycPayoutAccount } from '@/services/kycPayoutSetup';

const KycApproveSchema = z.object({
  userId: z.string().uuid('Invalid userId parameter'),
});

export const POST = createApiHandler({
  auth: { allowedRoles: ['ADMIN', 'SUPER_ADMIN'] },
  bodySchema: KycApproveSchema,
  handler: async ({ body }) => {
    const result = await setupOwnerKycPayoutAccount(body.userId);
    if (!result.success) {
      const status = result.status >= 500 ? 500 : result.status;
      const error = status >= 500 ? 'Internal Server Error' : (result.error || 'KYC payout setup failed');
      return NextResponse.json({ success: false, error }, { status });
    }

    return NextResponse.json({
      success: true,
      contact_id: result.contact_id,
      fund_account_id: result.fund_account_id,
    });
  },
});
