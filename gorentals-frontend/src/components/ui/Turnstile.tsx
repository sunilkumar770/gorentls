// src/components/ui/Turnstile.tsx
'use client';

import React, { useEffect, useRef } from 'react';

interface TurnstileProps {
  onVerify: (token: string) => void;
  onExpire?: () => void;
  onError?: () => void;
  theme?: 'light' | 'dark' | 'auto';
}

declare global {
  interface Window {
    onloadTurnstileCallback?: () => void;
    turnstile?: {
      render: (
        container: string | HTMLElement,
        options: {
          sitekey: string;
          callback: (token: string) => void;
          'expired-callback'?: () => void;
          'error-callback'?: () => void;
          theme?: 'light' | 'dark' | 'auto';
        }
      ) => string;
      remove: (widgetId: string) => void;
    };
  }
}

export function Turnstile({
  onVerify,
  onExpire,
  onError,
  theme = 'auto',
}: TurnstileProps) {
  const containerRef = useRef<HTMLDivElement>(null);
  const widgetIdRef = useRef<string | null>(null);

  const onVerifyRef = useRef(onVerify);
  const onExpireRef = useRef(onExpire);
  const onErrorRef = useRef(onError);

  useEffect(() => {
    onVerifyRef.current = onVerify;
    onExpireRef.current = onExpire;
    onErrorRef.current = onError;
  }, [onVerify, onExpire, onError]);

  const isProd = process.env.NODE_ENV === 'production';
  const configuredSiteKey = process.env.NEXT_PUBLIC_TURNSTILE_SITE_KEY;
  // Never fallback to test key in production. Only allow dummy key for local testing/dev.
  const siteKey = configuredSiteKey || (!isProd ? '1x00000000000000000000AA' : undefined);

  useEffect(() => {
    // If siteKey is absent in production, do not mount script or render widget
    if (!siteKey) return;

    // If turnstile script is not already loaded, append it
    const existingScript = document.getElementById('cf-turnstile-script');
    if (!existingScript) {
      const script = document.createElement('script');
      script.id = 'cf-turnstile-script';
      script.src = 'https://challenges.cloudflare.com/turnstile/v0/api.js?render=explicit';
      script.async = true;
      script.defer = true;
      document.body.appendChild(script);
    }

    const renderWidget = () => {
      if (window.turnstile && containerRef.current && !widgetIdRef.current) {
        try {
          const widgetId = window.turnstile.render(containerRef.current, {
            sitekey: siteKey,
            callback: (token: string) => onVerifyRef.current(token),
            'expired-callback': () => onExpireRef.current?.(),
            'error-callback': () => onErrorRef.current?.(),
            theme,
          });
          widgetIdRef.current = widgetId;
        } catch (e) {
          console.error('[Turnstile] Render error:', e);
        }
      }
    };

    let interval: ReturnType<typeof setInterval> | undefined;
    if (window.turnstile) {
      renderWidget();
    } else {
      // Wait for window.turnstile to become available
      interval = setInterval(() => {
        if (window.turnstile) {
          renderWidget();
          if (interval) {
            clearInterval(interval);
            interval = undefined;
          }
        }
      }, 100);
    }

    return () => {
      if (interval) {
        clearInterval(interval);
      }
      if (window.turnstile && widgetIdRef.current) {
        window.turnstile.remove(widgetIdRef.current);
        widgetIdRef.current = null;
      }
    };
  }, [siteKey, theme]);

  // If siteKey is absent in production, return null and do not render DOM container
  if (!siteKey) {
    return null;
  }

  return (
    <div className="flex justify-center my-4">
      <div ref={containerRef} className="cf-turnstile" />
    </div>
  );
}
