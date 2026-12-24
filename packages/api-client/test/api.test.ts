import { afterEach, describe, expect, it, vi } from 'vitest';
import { z } from 'zod';
import { api, ApiError, OfflineError, reach, session, SlowError } from '../src';

const ok = z.object({ ok: z.literal(true) });
const answer = (status: number, body: unknown) => new Response(JSON.stringify(body), { status });
afterEach(() => {
  vi.unstubAllGlobals();
  vi.useRealTimers();
});

describe('API client', () => {
  const schema = z.object({ name: z.string() });
  const reply = (status: number, body: unknown) =>
    vi.stubGlobal(
      'fetch',
      vi.fn(async () => new Response(JSON.stringify(body), { status })),
    );
  const error = (code: string) => ({ error: { code, message: 'No.', requestId: 'r', retryAfter: 9 } });
  afterEach(() => {
    vi.unstubAllGlobals();
    session.token = null;
    session.expired = () => {};
  });

  it('sends the token and checks the answer', async () => {
    session.token = 'abc';
    reply(200, { name: 'Amina', extra: 1 });
    expect(await api('GET', '/x', schema)).toEqual({ name: 'Amina' });
    expect(vi.mocked(fetch).mock.calls[0]![1]!.headers).toMatchObject({ Authorization: 'Bearer abc' });
    reply(200, { name: 5 });
    await expect(api('GET', '/x', schema)).rejects.toThrow();
  });
  it('tells a refusal, an outage and an expired session apart', async () => {
    session.expired = vi.fn();
    reply(409, error('PRICE_CHANGED'));
    await expect(api('GET', '/x', schema)).rejects.toMatchObject({ code: 'PRICE_CHANGED', retryAfter: 9 });
    reply(502, '<html>');
    await expect(api('GET', '/x', schema)).rejects.toBeInstanceOf(ApiError);
    vi.stubGlobal('fetch', vi.fn().mockRejectedValue(new TypeError('Network request failed')));
    await expect(api('GET', '/x', schema)).rejects.toBeInstanceOf(OfflineError);
    reply(401, error('UNAUTHENTICATED'));
    await expect(api('GET', '/x', schema)).rejects.toMatchObject({ status: 401 });
    expect(session.expired).not.toHaveBeenCalled(); // a guest has no session to lose
    session.token = 'old';
    await expect(api('GET', '/x', schema)).rejects.toMatchObject({ status: 401 });
    expect(session.expired).toHaveBeenCalledOnce();
  });
});

describe('a connection that goes nowhere', () => {
  it('is noticed after two lost requests, and ends with the next answer', async () => {
    const seen: boolean[] = [];
    const stop = reach.watch(() => seen.push(reach.ok()));
    const get = () => api('GET', '/v1/x', ok).catch(() => null);
    vi.stubGlobal('fetch', async () => answer(200, { ok: true }));
    await get();
    vi.stubGlobal('fetch', async () => Promise.reject(new TypeError('Network request failed')));
    await get();
    expect(reach.ok()).toBe(true);
    await get();
    await get();
    expect(reach.ok()).toBe(false);
    // A refusal is still an answer from KIOSK. A gateway's error isn't.
    vi.stubGlobal('fetch', async () => answer(502, null));
    await get();
    expect(reach.ok()).toBe(false);
    vi.stubGlobal('fetch', async () => answer(404, null));
    await get();
    expect(reach.ok()).toBe(true);
    expect(seen).toEqual([false, true]);
    stop();
  });
});

describe('a bad connection', () => {
  const never = (_url: string, init?: RequestInit) =>
    new Promise<Response>((_, reject) => {
      const stop = () => reject(new DOMException('Aborted', 'AbortError'));
      if (init?.signal?.aborted) stop();
      init?.signal?.addEventListener('abort', stop);
    });
  it('gives up after 20 seconds and says so differently from no signal', async () => {
    vi.useFakeTimers();
    vi.stubGlobal('fetch', never);
    const slow = expect(api('GET', '/v1/x', ok)).rejects.toBeInstanceOf(SlowError);
    await vi.advanceTimersByTimeAsync(20_000);
    await slow;
  });
  it('sends an order or payment once only: the person decides whether to try again', async () => {
    const calls = vi.fn(async () => Promise.reject(new TypeError('Network request failed')));
    vi.stubGlobal('fetch', calls);
    await expect(api('POST', '/v1/payments/mpesa/stk', ok, { orderId: 'o1' })).rejects.toBeInstanceOf(
      OfflineError,
    );
    expect(calls).toHaveBeenCalledOnce();
  });
  it('stops a search that is no longer wanted, without calling it a failure', async () => {
    vi.stubGlobal('fetch', never);
    const stop = new AbortController();
    const search = api('GET', '/v1/catalog/products?q=pi', ok, undefined, { signal: stop.signal });
    stop.abort();
    await expect(search).rejects.not.toBeInstanceOf(OfflineError);
  });
});
