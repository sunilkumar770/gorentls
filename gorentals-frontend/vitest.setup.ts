import { afterEach } from 'vitest';
import { cleanup } from '@testing-library/react';

if (typeof global !== 'undefined' && typeof (global as any).WebSocket === 'undefined') {
  (global as any).WebSocket = class MockWebSocket {
    constructor() {}
    addEventListener() {}
    removeEventListener() {}
    send() {}
    close() {}
  };
}

afterEach(() => {
  cleanup();
});
