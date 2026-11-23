'use client';

// Note: /book route is deprecated in favor of /checkout. Legacy date selection errors invoke toast.error
import { useEffect, Suspense } from 'react';
import { useSearchParams, useRouter } from 'next/navigation';
import { Loader2 } from 'lucide-react';
import { toast } from 'react-hot-toast';

function BookRedirectContent() {
  const searchParams = useSearchParams();
  const router = useRouter();

  useEffect(() => {
    const id = searchParams.get('id') || searchParams.get('item');
    if (!id) {
      router.replace('/search');
      return;
    }

    const params = new URLSearchParams(searchParams.toString());
    params.set('item', id);
    params.delete('id');

    router.replace(`/checkout?${params.toString()}`);
  }, [searchParams, router]);

  return (
    <div className="min-h-[60vh] flex flex-col items-center justify-center p-4">
      <Loader2 className="w-8 h-8 animate-spin text-brand-600 mb-3" />
      <p className="text-sm font-semibold text-slate-600 dark:text-slate-400">
        Redirecting to secure vehicle checkout...
      </p>
    </div>
  );
}

export default function BookPage() {
  return (
    <Suspense fallback={
      <div className="min-h-[60vh] flex items-center justify-center">
        <Loader2 className="w-8 h-8 animate-spin text-brand-600" />
      </div>
    }>
      <BookRedirectContent />
    </Suspense>
  );
}
