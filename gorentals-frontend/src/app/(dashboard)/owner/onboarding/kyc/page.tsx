// OWN-05: Redirect legacy /owner/onboarding/kyc to unified /owner/kyc
import { redirect } from 'next/navigation';

export default function OwnerKYCOnboardingRedirect() {
  redirect('/owner/kyc');
}
