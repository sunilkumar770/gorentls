import { afterAll, afterEach, beforeAll, vi } from 'vitest';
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

const INITIAL_ENV_SNAPSHOT = { ...process.env };
const CLOCK_OFFSET_DAYS = Number(process.env.TEST_CLOCK_OFFSET_DAYS || '0');
const TIME_TRAVEL_ACTIVE = Number.isFinite(CLOCK_OFFSET_DAYS) && CLOCK_OFFSET_DAYS !== 0;

beforeAll(() => {
  if (TIME_TRAVEL_ACTIVE) {
    const shifted = new Date(Date.now() + CLOCK_OFFSET_DAYS * 86_400_000);
    vi.useFakeTimers({ shouldAdvanceTime: true });
    vi.setSystemTime(shifted);
  }
});

afterEach(() => {
  cleanup();
});

afterAll(() => {
  if (TIME_TRAVEL_ACTIVE) {
    vi.useRealTimers();
  }
  for (const key of Object.keys(process.env)) {
    if (!(key in INITIAL_ENV_SNAPSHOT)) delete process.env[key];
  }
  Object.assign(process.env, INITIAL_ENV_SNAPSHOT);
});
