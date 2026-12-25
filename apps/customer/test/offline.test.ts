import { forgetSaved, keepSaving, restore, worthSaving } from '@kiosk/api-client/saved';
import { disk } from '@kiosk/utilities/testing/storage';
import { QueryClient } from '@tanstack/react-query';
import { afterEach, describe, expect, it, vi } from 'vitest';

afterEach(() => vi.useRealTimers());

describe('what is kept for opening without a connection', () => {
  const state = (data: unknown) => ({ status: 'success', data }) as never;
  it('is what anyone can see, never an order, address or payment', () => {
    expect(worthSaving({ queryKey: ['store', 's1'], state: state({}) })).toBe(true);
    expect(worthSaving({ queryKey: ['businesses', 'search', 'milk'], state: state({}) })).toBe(false);
    for (const what of ['orders', 'addresses', 'recipients', 'payment', 'tracking', 'rewards', 'jobs'])
      expect(worthSaving({ queryKey: [what], state: state({}) })).toBe(false);
  });
  it('is never saved under where the customer lives', () => {
    expect(worthSaving({ queryKey: ['store', 's1', 'Nyali/a1'], state: state({}) })).toBe(true);
    expect(
      worthSaving({ queryKey: ['store', 's1', 'near=39.7165,-4.0219&to=Nyali'], state: state({}) }),
    ).toBe(false);
  });
  it('comes back after a restart, for a day, and goes when someone signs out', async () => {
    vi.useFakeTimers();
    const client = new QueryClient();
    const stop = keepSaving(client);
    client.setQueryData(['store', 's1'], { name: 'Swahili Bites' });
    client.setQueryData(['orders'], { address: 'Links Road' });
    await vi.advanceTimersByTimeAsync(2_000);
    expect(disk.get('kiosk.saved')).not.toContain('Links Road');
    const again = new QueryClient();
    await restore(again);
    expect(again.getQueryData(['store', 's1'])).toEqual({ name: 'Swahili Bites' });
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
  });
});
