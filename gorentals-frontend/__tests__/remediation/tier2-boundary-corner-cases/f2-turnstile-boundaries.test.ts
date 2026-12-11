// gorentals-frontend/__tests__/remediation/tier2-boundary-corner-cases/f2-turnstile-boundaries.test.ts
import React from 'react';
import { describe, it, expect, vi, beforeEach, afterEach } from 'vitest';
import { render } from '@testing-library/react';
import { Turnstile } from '@/components/ui/Turnstile';

describe('Tier 2: Feature 2 Boundaries (Turnstile Security Corner Cases on Real Component)', () => {
  const originalEnv = process.env;

  beforeEach(() => {
    vi.resetModules();
    process.env = { ...originalEnv };
    const existingScript = document.getElementById('cf-turnstile-script');
    if (existingScript) existingScript.remove();
    delete (window as any).turnstile;
  });

  afterEach(() => {
    process.env = originalEnv;
    const existingScript = document.getElementById('cf-turnstile-script');
    if (existingScript) existingScript.remove();
    delete (window as any).turnstile;
  });

  // F2-B1: Empty String Site Key in Production on Real Turnstile Component
  it('F2-B1: should return null when site key is empty string in production', () => {
    (process.env as any).NODE_ENV = 'production';
    vi.stubEnv('NEXT_PUBLIC_TURNSTILE_SITE_KEY', '');

    const { container } = render(React.createElement(Turnstile, { onVerify: vi.fn() }));

    // Empty string is falsy, siteKey evaluates to undefined, returns null
    expect(container.firstChild).toBeNull();
    expect(document.getElementById('cf-turnstile-script')).toBeNull();
  });

  // F2-B2: Token Expiration Callback Integration on Real Turnstile Component
  it('F2-B2: should trigger onExpire callback when Cloudflare widget fires expired-callback', () => {
    (process.env as any).NODE_ENV = 'development';
    let triggerExpire: (() => void) | undefined;

    (window as any).turnstile = {
      render: vi.fn((_el: HTMLElement, opts: any) => {
        triggerExpire = opts['expired-callback'];
        return 'widget-exp-1';
      }),
      remove: vi.fn(),
    };

    const onExpireSpy = vi.fn();
    render(React.createElement(Turnstile, { onVerify: vi.fn(), onExpire: onExpireSpy }));

    expect(triggerExpire).toBeDefined();
    triggerExpire?.();
    expect(onExpireSpy).toHaveBeenCalledTimes(1);
  });

  // F2-B3: Widget Render Error Callback on Real Turnstile Component
  it('F2-B3: should trigger onError callback when widget fires error-callback', () => {
    (process.env as any).NODE_ENV = 'development';
    let triggerError: (() => void) | undefined;

    (window as any).turnstile = {
      render: vi.fn((_el: HTMLElement, opts: any) => {
        triggerError = opts['error-callback'];
        return 'widget-err-1';
      }),
      remove: vi.fn(),
    };

    const onErrorSpy = vi.fn();
    render(React.createElement(Turnstile, { onVerify: vi.fn(), onError: onErrorSpy }));

    expect(triggerError).toBeDefined();
    triggerError?.();
    expect(onErrorSpy).toHaveBeenCalledTimes(1);
  });

  // F2-B4: Exception Containment on window.turnstile.render Throw
  it('F2-B4: should safely catch rendering exceptions from window.turnstile without unhandled crash', () => {
    (process.env as any).NODE_ENV = 'development';
    const consoleErrorSpy = vi.spyOn(console, 'error').mockImplementation(() => {});

    (window as any).turnstile = {
      render: vi.fn(() => {
        throw new Error('Cloudflare Turnstile DOM binding collision');
      }),
      remove: vi.fn(),
    };

    expect(() => {
      render(React.createElement(Turnstile, { onVerify: vi.fn() }));
    }).not.toThrow();

    expect(consoleErrorSpy).toHaveBeenCalledWith(
      expect.stringContaining('[Turnstile] Render error:'),
      expect.any(Error)
    );

    consoleErrorSpy.mockRestore();
  });

  // F2-B5: Idempotent Script Insertion Across Multiple Mounts
  it('F2-B5: should avoid duplicate script tags when component mounts multiple times', () => {
    (process.env as any).NODE_ENV = 'development';

    render(React.createElement(Turnstile, { onVerify: vi.fn() }));
    render(React.createElement(Turnstile, { onVerify: vi.fn() }));

    const scripts = document.querySelectorAll('script#cf-turnstile-script');
    expect(scripts.length).toBe(1);
  });
});
