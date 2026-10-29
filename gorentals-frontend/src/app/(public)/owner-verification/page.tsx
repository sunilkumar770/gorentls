import { permanentRedirect } from 'next/navigation';

export default function LegacyOwnerVerificationRedirect() {
  permanentRedirect('/owner/verification');
}
