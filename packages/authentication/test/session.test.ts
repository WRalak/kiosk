import { api, OfflineError, session } from '@kiosk/api-client';
import { vault } from '@kiosk/utilities/testing/native';
import { disk } from '@kiosk/utilities/testing/storage';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { z } from 'zod';
import { leave, onLeave, useSession } from '../src';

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
  await useSession.getState().signIn(pair(1), { id: 'a1', phone: '254712345678' } as never);
});
afterEach(() => {
  vi.unstubAllGlobals();
  vi.useRealTimers();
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

it('drops what each app asked to have dropped, and drafts, on signing out', async () => {
  vi.stubGlobal('fetch', async () => answer(200, { ok: true }));
  const forget = vi.fn();
  onLeave(forget);
  disk.set('kiosk.draft.product.new', '{}');
  disk.set('kiosk.saved', '{}');
  await leave();
  expect(forget).toHaveBeenCalledOnce();
  expect(disk.has('kiosk.draft.product.new')).toBe(false);
  expect(disk.has('kiosk.saved')).toBe(false);
  expect(useSession.getState()).toMatchObject({ signedIn: false, me: null });
});
