import { afterEach, describe, expect, it, vi } from 'vitest';
import config from '../next.config';
import { newKey } from '../src/lib/browser';

describe('a console opened by its address on the network', () => {
  afterEach(() => vi.unstubAllGlobals());

  it('gets its scripts in development, or none of its buttons would work', () => {
    expect(config.allowedDevOrigins).toContain('127.0.0.1');
    expect(config.allowedDevOrigins!.every((x) => !x.includes('*'))).toBe(true);
  });

  it('still makes a key for each action, without the browser’s own', () => {
    const real = globalThis.crypto;
    vi.stubGlobal('crypto', { getRandomValues: real.getRandomValues.bind(real) });
    const keys = Array.from({ length: 50 }, newKey);
    expect(new Set(keys).size).toBe(50);
    for (const k of keys)
      expect(k).toMatch(/^[0-9a-f]{8}-[0-9a-f]{4}-4[0-9a-f]{3}-[89ab][0-9a-f]{3}-[0-9a-f]{12}$/);
  });
});
