import React from 'react';

// Health check URL helper
const getHealthUrl = () => {
  if (process.env.NEXT_PUBLIC_API_URL) {
    return `${process.env.NEXT_PUBLIC_API_URL}/health`;
  }
  return process.env.NODE_ENV === 'production'
    ? 'https://gorentals-backend.onrender.com/api/health'
    : 'http://localhost:8080/api/health';
};

// Ping /api/health with 3s timeout
async function checkBackendHealth(): Promise<boolean> {
  const url = getHealthUrl();
  try {
    const controller = new AbortController();
    const timeoutId = setTimeout(() => controller.abort(), 3000);

    const res = await fetch(url, {
      signal: controller.signal,
      cache: 'no-store',
    });

    clearTimeout(timeoutId);

    if (!res.ok) return false;
    const body = await res.json();
    return body?.status === 'UP';
  } catch {
    return false;
  }
}

export default async function AdminLayout({
  children,
}: {
  children: React.ReactNode;
}) {
  const isHealthy = await checkBackendHealth();

  return (
    <div className="flex min-h-screen flex-col bg-background">
      {!isHealthy && (
        <div 
          id="admin-health-banner"
          className="bg-amber-50 border-b border-amber-200 text-amber-800 px-4 py-3 text-sm font-medium shadow-sm transition-all"
        >
          <div className="max-w-7xl mx-auto flex items-center justify-between flex-wrap gap-2">
            <div className="flex items-center gap-2">
              <span className="text-base">⚠️</span>
              <p>
                <strong>Payment & payout operations are starting up (~30s).</strong>{' '}
                Listing approvals, user management, and KYC work normally.
              </p>
            </div>
          </div>
        </div>
      )}
      <div className="flex-1 w-full">
        {children}
      </div>
    </div>
  );
}
