import { disk } from '@kiosk/utilities/testing/storage';
import { vault } from '@kiosk/utilities/testing/native';
import { beforeEach, describe, expect, it, vi } from 'vitest';
import { leave, useSession } from '../src';
import { tourSeen, useTourSeen } from '../src/tour';

const key = 'kiosk.tour';
const kept = () => (JSON.parse(disk.get(key) ?? 'null') as { state: unknown } | null)?.state;

beforeEach(async () => {
  disk.clear();
  vault.clear();
  useTourSeen.setState({ seen: false });
  await useSession.getState().load();
});

describe('the first pages', () => {
  it('are new on a new phone, and are remembered once seen or skipped', async () => {
    expect(useTourSeen.getInitialState().seen).toBe(false);
    tourSeen();
    await vi.waitFor(() => expect(kept()).toEqual({ seen: true }));
  });

  it('are still remembered when the app starts again', async () => {
    disk.set(key, JSON.stringify({ state: { seen: true }, version: 0 }));
    await useTourSeen.persist.rehydrate();
    expect(useTourSeen.getState().seen).toBe(true);
  });

  it('don’t come back when someone logs out', async () => {
    tourSeen();
    await useSession.getState().signIn({ token: 'a'.repeat(43), refreshToken: 'b'.repeat(43) }, {
      id: 'a1',
      phone: '254712345678',
    } as never);
    await leave();
    expect(useSession.getState().me).toBeNull();
    expect(useTourSeen.getState().seen).toBe(true);
    expect(kept()).toEqual({ seen: true });
  });

  it('keep nothing about the person or their sign-in', async () => {
    tourSeen();
    await vi.waitFor(() => expect(disk.has(key)).toBe(true));
    expect(Object.keys(kept() as object)).toEqual(['seen']);
  });
});
