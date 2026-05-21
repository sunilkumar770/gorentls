import { Button } from '@/components/ui/Button';

export default function GoogleAuthButton({ label = 'Continue with Google' }: { label?: string }) {
  return (
    <Button variant="outline" fullWidth className="gap-3">
      <img src="https://www.gstatic.com/firebasejs/ui/2.0.0/images/auth/google.svg" className="w-4 h-4" alt="" />
      {label}
    </Button>
  );
}
