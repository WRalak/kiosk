import { QueryClient } from '@tanstack/react-query';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { z } from 'zod';

const { disk, vault } = vi.hoisted(() => ({
  disk: new Map<string, string>(),
  vault: new Map<string, string>(),
}));
vi.mock('@react-native-async-storage/async-storage', () => ({
  default: {
    getItem: async (k: string) => disk.get(k) ?? null,
    setItem: async (k: string, v: string) => void disk.set(k, v),
    removeItem: async (k: string) => void disk.delete(k),
    getAllKeys: async () => [...disk.keys()],
  },
}));
vi.mock('expo-secure-store', () => ({
  AFTER_FIRST_UNLOCK_THIS_DEVICE_ONLY: 1,
  getItemAsync: async (k: string) => vault.get(k) ?? null,
  setItemAsync: async (k: string, v: string) => void vault.set(k, v),
  deleteItemAsync: async (k: string) => void vault.delete(k),
}));
vi.mock('expo-crypto', () => ({ randomUUID: () => crypto.randomUUID() }));
vi.mock('expo-constants', () => ({ default: { expoConfig: { version: '1.0.0' } } }));

import { api, OfflineError, reach, session, SlowError } from '../src/lib/api';
import { emptyBasket, makeLine, type CatalogProduct } from '../src/lib/basket';
import { forgetDrafts, readDraft } from '../src/lib/draft';
import { pushTarget } from '../src/lib/push-target';
import { forgetSaved, keepSaving, restore, worthSaving } from '../src/lib/saved';
import { useBasket } from '../src/stores/basket';
import { useSession } from '../src/stores/session';

const ok = z.object({ ok: z.literal(true) });
const answer = (status: number, body: unknown) => new Response(JSON.stringify(body), { status });
const refused = () => answer(401, { error: { code: 'UNAUTHENTICATED', message: 'Sign in again.' } });
const pair = (n: number) => ({
  token: `access-${n}`.padEnd(43, 'x'),
  refreshToken: `refresh-${n}`.padEnd(43, 'x'),
});
const keyOf = (init: RequestInit | undefined) =>
  (init?.headers as Record<string, string>)['Authorization']?.slice(7);

beforeEach(async () => {
  disk.clear();
  vault.clear();
  await useSession.getState().load();
  await useSession.getState().signIn(pair(1), { id: 'a1' } as never);
});
afterEach(() => {
  vi.unstubAllGlobals();
  vi.useRealTimers();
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

describe('sign-in keys on the phone', () => {
  it('are in the keychain and nowhere else', async () => {
    await vi.waitFor(() => expect(disk.size).toBeGreaterThan(0));
    expect(JSON.parse(vault.get('kiosk.session')!)).toEqual(pair(1));
    expect(JSON.stringify([...disk])).not.toMatch(/access-|refresh-/);
    await useSession.getState().signOut();
    expect(vault.has('kiosk.session')).toBe(false);
    expect(session).toMatchObject({ token: null, refreshToken: null });
  });

  it('are swapped once for many requests, saved before use, and nobody notices', async () => {
    let swaps = 0;
    vi.stubGlobal('fetch', async (url: string, init?: RequestInit) => {
      if (url.endsWith('/auth/refresh')) {
        swaps++;
        return answer(200, pair(2));
      }
      if (keyOf(init) !== pair(2).token) return refused();
      expect(vault.get('kiosk.session')).toContain('refresh-2');
      return answer(200, { ok: true });
    });
    const expired = vi.spyOn(session, 'expired');
    await Promise.all([1, 2, 3, 4].map((n) => api('GET', `/v1/x/${n}`, ok)));
    expect(swaps).toBe(1);
    expect(expired).not.toHaveBeenCalled();
  });

  it('sign the person out when refused, but not when the connection drops', async () => {
    const expired = vi.spyOn(session, 'expired').mockImplementation(() => {});
    vi.stubGlobal('fetch', async (url: string) => {
      if (url.endsWith('/auth/refresh')) throw new TypeError('Network request failed');
      return refused();
    });
    await expect(api('GET', '/v1/x', ok)).rejects.toBeInstanceOf(OfflineError);
    expect(expired).not.toHaveBeenCalled();
    vi.stubGlobal('fetch', async () => refused());
    await expect(api('GET', '/v1/x', ok)).rejects.toMatchObject({ status: 401 });
    expect(expired).toHaveBeenCalledOnce();
    expired.mockRestore();
  });

  it('do not come back if the person signs out during a swap', async () => {
    let finish: (() => void) | undefined;
    vi.stubGlobal('fetch', async (url: string) => {
      if (!url.endsWith('/auth/refresh')) return refused();
      await new Promise<void>((done) => (finish = done));
      return answer(200, pair(2));
    });
    const asked = api('GET', '/v1/x', ok).catch(() => {});
    await vi.waitFor(() => expect(finish).toBeDefined());
    await useSession.getState().signOut();
    finish!();
    await asked;
    expect(vault.has('kiosk.session')).toBe(false);
    expect(session.token).toBeNull();
  });
});

describe('a bad connection', () => {
  const never = (_url: string, init?: RequestInit) =>
    new Promise<Response>((_, reject) =>
      init?.signal?.addEventListener('abort', () => reject(new DOMException('Aborted', 'AbortError'))),
    );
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

describe('the basket and checkout', () => {
  const pilau = {
    id: 'p1',
    name: 'Pilau',
    price: 450,
    wasPrice: null,
    variants: [],
    addons: [],
    images: [],
  } as unknown as CatalogProduct;
  it('survive closing the app, with the same key so a second tap can’t place a second order', async () => {
    useBasket
      .getState()
      .add({ id: 's1', name: 'Swahili Bites', cover: null }, makeLine(pilau, { addons: [], qty: 2 }));
    useBasket.getState().choose({ method: 'cash', fulfilment: 'pickup' });
    const key = useBasket.getState().checkoutKey();
    expect(useBasket.getState().checkoutKey()).toBe(key);
    const saved = disk.get('kiosk.basket')!;
    // As if the app had been closed: memory is empty, the phone's storage isn't.
    useBasket.setState(emptyBasket);
    disk.set('kiosk.basket', saved);
    await useBasket.persist.rehydrate();
    expect(useBasket.getState()).toMatchObject({
      clientKey: key,
      choices: { method: 'cash', fulfilment: 'pickup' },
      lines: [{ qty: 2 }],
    });
    useBasket
      .getState()
      .add({ id: 's1', name: 'Swahili Bites', cover: null }, makeLine(pilau, { addons: [], qty: 1 }));
    expect(useBasket.getState().checkoutKey()).not.toBe(key);
  });
});

describe('what is kept for opening without a connection', () => {
  const state = (data: unknown) => ({ status: 'success', data }) as never;
  it('is public, or the delivery in a rider’s hands', () => {
    expect(worthSaving({ queryKey: ['customer', 'store', 's1'], state: state({}) })).toBe(true);
    expect(worthSaving({ queryKey: ['rider', 'jobs', 'j1'], state: state({ status: 'picked_up' }) })).toBe(
      true,
    );
    expect(worthSaving({ queryKey: ['rider', 'jobs', 'j1'], state: state({ status: 'delivered' }) })).toBe(
      false,
    );
    expect(worthSaving({ queryKey: ['rider', 'jobs'], state: state({ offers: [{}], active: null }) })).toBe(
      false,
    );
    for (const what of ['orders', 'addresses', 'payment', 'tracking', 'finance', 'earnings', 'shop'])
      for (const role of ['customer', 'business', 'rider'])
        expect(worthSaving({ queryKey: [role, what], state: state({}) })).toBe(false);
  });
  it('comes back after a restart, for a day, and goes when someone signs out', async () => {
    vi.useFakeTimers();
    const client = new QueryClient();
    const stop = keepSaving(client);
    client.setQueryData(['customer', 'store', 's1'], { name: 'Swahili Bites' });
    client.setQueryData(['customer', 'orders'], { address: 'Links Road' });
    await vi.advanceTimersByTimeAsync(2_000);
    expect(disk.get('kiosk.saved')).not.toContain('Links Road');
    const again = new QueryClient();
    await restore(again);
    expect(again.getQueryData(['customer', 'store', 's1'])).toEqual({ name: 'Swahili Bites' });
    vi.setSystemTime(Date.now() + 86_400_001);
    const late = new QueryClient();
    await restore(late);
    expect(late.getQueryCache().getAll()).toHaveLength(0);
    await forgetSaved();
    expect(disk.has('kiosk.saved')).toBe(false);
    stop();
    for (const c of [client, again, late]) c.clear();
  });
  it('starts clean when the saved copy is damaged', async () => {
    disk.set('kiosk.saved', '{"at":');
    await restore(new QueryClient());
    expect(disk.has('kiosk.saved')).toBe(false);
    expect(readDraft('{"form":')).toBeNull();
  });
  it('drops half-finished products on signing out', async () => {
    disk.set('kiosk.draft.product.new', '{}');
    disk.set('kiosk.other', '1');
    await forgetDrafts();
    expect([...disk.keys()]).toContain('kiosk.other');
    expect(disk.has('kiosk.draft.product.new')).toBe(false);
  });
});

it('opens only plain KIOSK pages from a notification', () => {
  expect(pushTarget('/customer/track/6b2c201f0f81301270a597c3')).toMatchObject({ role: 'customer' });
  expect(pushTarget('/privacy')).toEqual({ path: '/privacy', role: null });
  for (const bad of [
    'https://example.com/customer',
    '//example.com',
    '/admin',
    '/auth/otp?phone=1',
    '/customer/pay/1?phone=0712345678',
    '/customer/../delete',
    '/customerx',
    'kiosk://customer',
    7,
    null,
    undefined,
  ])
    expect(pushTarget(bad)).toBeNull();
});
