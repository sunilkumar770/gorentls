import { describe, it, expect } from 'vitest';
import { safeJsonLd } from '@/lib/utils';

describe('PR A Launch Blockers', () => {
  it('safeJsonLd escapes </script> and HTML-significant characters to prevent stored XSS', () => {
    const payload = {
      name: 'Royal Enfield </script><script>alert("xss")</script> & More',
      description: 'Line\u2028Break\u2029End',
    };
    const serialized = safeJsonLd(payload);
    expect(serialized).not.toContain('</script>');
    expect(serialized).not.toContain('<');
    expect(serialized).not.toContain('>');
    expect(serialized).not.toContain('&');
    expect(serialized).toContain('\\u003c/script\\u003e');
    expect(JSON.parse(serialized)).toEqual(payload);
  });
});
