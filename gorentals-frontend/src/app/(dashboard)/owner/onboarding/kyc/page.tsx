// OWN-05: Redirect legacy /owner/onboarding/kyc directly to unified /dashboard/kyc
import { redirect } from 'next/navigation';

export default function OwnerKYCOnboardingRedirect() {
  redirect('/dashboard/kyc');
}
