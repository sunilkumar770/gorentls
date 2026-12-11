import React from 'react';
import { describe, it, expect, vi, beforeEach, afterEach } from 'vitest';
import { render, cleanup } from '@testing-library/react';
import { Turnstile } from '@/components/ui/Turnstile';
import ContactForm from '@/app/(public)/contact/ContactForm';

describe('Tier 1: Feature 2 (/contact Turnstile Security on Real Component)', () => {
  const originalEnv = process.env;

  beforeEach(() => {
    vi.resetModules();
    process.env = { ...originalEnv };
    // Clear scripts from DOM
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

  // F2-1: Production Dummy Key Guard on REAL Turnstile Component
  it('F2-1: should return null and not inject script when in production and key is unconfigured', () => {
    (process.env as any).NODE_ENV = 'production';
    delete process.env.NEXT_PUBLIC_TURNSTILE_SITE_KEY;

    const { container } = render(React.createElement(Turnstile, { onVerify: vi.fn() }));

    // Container should be empty (component returns null)
    expect(container.firstChild).toBeNull();
    // Turnstile challenge script should NOT be appended
    expect(document.getElementById('cf-turnstile-script')).toBeNull();
  });

  // F2-2: Production Valid Key Resolution on REAL Turnstile Component
  it('F2-2: should render container and append script when site key is explicitly configured in production', () => {
    (process.env as any).NODE_ENV = 'production';
    vi.stubEnv('NEXT_PUBLIC_TURNSTILE_SITE_KEY', '0x4AAAAAAAPROD_KEY_12345');

    const { container } = render(React.createElement(Turnstile, { onVerify: vi.fn() }));

    // DOM container is rendered
    expect(container.querySelector('.cf-turnstile')).not.toBeNull();
    // Script tag is appended to document.body
    const script = document.getElementById('cf-turnstile-script') as HTMLScriptElement;
    expect(script).not.toBeNull();
    expect(script.src).toContain('challenges.cloudflare.com/turnstile');
  });

  // F2-3: Development Fallback Key Allowance on REAL Turnstile Component
  it('F2-3: should render container with fallback testing key when in development mode', () => {
    (process.env as any).NODE_ENV = 'development';
    delete process.env.NEXT_PUBLIC_TURNSTILE_SITE_KEY;

    let capturedSiteKey: string | undefined;
    (window as any).turnstile = {
      render: vi.fn((_el: HTMLElement, opts: any) => {
        capturedSiteKey = opts.sitekey;
        return 'widget-dev-1';
      }),
      remove: vi.fn(),
    };

    const { container } = render(React.createElement(Turnstile, { onVerify: vi.fn() }));

    expect(container.querySelector('.cf-turnstile')).not.toBeNull();
    expect(capturedSiteKey).toBe('1x00000000000000000000AA');
  });

  // F2-4: Window Turnstile Widget Mounting & Options Passing on REAL Turnstile Component
  it('F2-4: should invoke window.turnstile.render with proper theme and callback options', () => {
    (process.env as any).NODE_ENV = 'development';
    const mockRender = vi.fn(() => 'widget-id-789');
    (window as any).turnstile = {
      render: mockRender,
      remove: vi.fn(),
    };

    render(React.createElement(Turnstile, { onVerify: vi.fn() }));

    expect(mockRender).toHaveBeenCalledWith(
      expect.any(HTMLElement),
      expect.objectContaining({
        sitekey: '1x00000000000000000000AA',
        theme: 'auto',
        callback: expect.any(Function),
      })
    );
  });

  // F2-5: onVerify Callback Execution on REAL Turnstile Component
  it('F2-5: should invoke onVerify callback when window.turnstile triggers its verification handler', () => {
    (process.env as any).NODE_ENV = 'development';
    let triggerCallback: ((token: string) => void) | undefined;

    (window as any).turnstile = {
      render: vi.fn((_el: HTMLElement, opts: any) => {
        triggerCallback = opts.callback;
        return 'widget-test-1';
      }),
      remove: vi.fn(),
    };

    const onVerifySpy = vi.fn();
    render(React.createElement(Turnstile, { onVerify: onVerifySpy }));

    expect(triggerCallback).toBeDefined();
    triggerCallback?.('cf-verified-token-xyz');

    expect(onVerifySpy).toHaveBeenCalledWith('cf-verified-token-xyz');
  });

  // F2-6: Unmount Widget Cleanup on REAL Turnstile Component
  it('F2-6: should invoke window.turnstile.remove upon unmounting the component', () => {
    (process.env as any).NODE_ENV = 'development';
    const mockRemove = vi.fn();
    (window as any).turnstile = {
      render: vi.fn(() => 'widget-to-remove-123'),
      remove: mockRemove,
    };

    const { unmount } = render(React.createElement(Turnstile, { onVerify: vi.fn() }));

    expect(mockRemove).not.toHaveBeenCalled();
    unmount();
    expect(mockRemove).toHaveBeenCalledWith('widget-to-remove-123');
  });

  // F2-7: Real ContactForm Production Behavior without Site Key
  it('F2-7: should not render Turnstile widget inside real ContactForm when in unconfigured production', () => {
    (process.env as any).NODE_ENV = 'production';
    delete process.env.NEXT_PUBLIC_TURNSTILE_SITE_KEY;

    const { container } = render(React.createElement(ContactForm));
    expect(container.querySelector('.cf-turnstile')).toBeNull();
    expect(document.getElementById('cf-turnstile-script')).toBeNull();
    cleanup();
  });

  // F2-8: Real ContactForm Development Behavior
  it('F2-8: should mount Turnstile widget inside real ContactForm when in development mode', () => {
    (process.env as any).NODE_ENV = 'development';
    delete process.env.NEXT_PUBLIC_TURNSTILE_SITE_KEY;

    const { container } = render(React.createElement(ContactForm));
    expect(container.querySelector('.cf-turnstile')).not.toBeNull();
    cleanup();
  });
});
