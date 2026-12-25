'use client';

import { tracking as trackingSchema, type Tracking } from '@kiosk/validation';
import { useRouter } from 'next/navigation';
import { useCallback, useEffect, useRef, useState } from 'react';
import { io } from 'socket.io-client';
import { z } from 'zod';
import { liveTicket, reachable } from '@/lib/actions';

const freeRider = z.object({
  riderId: z.string(),
  lng: z.number(),
  lat: z.number(),
  status: z.string(),
  simulated: z.boolean(),
});
export type FreeRider = z.infer<typeof freeRider>;
interface Follow {
  tracking: (t: Tracking) => void;
  rider: (r: FreeRider) => void;
}
/** How often the page asks by itself: as a safety net while messages arrive, and often when they don't. */
const NET = 30_000;
const POLL = 10_000;
/** One burst of messages is one question. */
const GATHER = 1_000;

/**
 * Keeps a page current. The server says that something changed, and the page asks again through its own checks, so
 * nothing private is in the message. With `follow`, riders' positions come too, for those who may see them.
 * `polling` is without a connection, when the page asks every ten seconds. `stale` is without an answer to that either:
 * the page keeps what it last had, and has to say so.
 */
export function useLive(follow?: Follow): 'live' | 'polling' | 'stale' {
  const router = useRouter();
  const [joined, setJoined] = useState(false);
  const latest = useRef(follow);
  useEffect(() => {
    latest.current = follow;
  });
  const positions = Boolean(follow);
  const [lost, setLost] = useState(false);
  const refresh = useCallback(async () => {
    if (document.hidden || document.querySelector('dialog[open]')) return;
    const there = await reachable().catch(() => false);
    setLost(!there);
    if (there) router.refresh();
  }, [router]);

  useEffect(() => {
    let over = false;
    let close = () => {};
    let again: ReturnType<typeof setTimeout> | undefined;
    let soon: ReturnType<typeof setTimeout> | undefined;
    // A ticket opens one connection, so each reconnection asks for a new one.
    const open = async () => {
      const pass = await liveTicket().catch(() => null);
      if (over) return;
      if (!pass) return void (again = setTimeout(() => void open(), 15_000));
      const socket = io(pass.url, {
        path: '/live',
        auth: { token: pass.ticket, kind: 'admin' },
        transports: ['websocket', 'polling'],
        reconnection: false,
      });
      close = () => socket.close();
      const retry = () => {
        setJoined(false);
        socket.close();
        if (!over) again = setTimeout(() => void open(), 5_000);
      };
      socket.on('connect', () => {
        socket.emit('admin:news', (ack: { ok?: boolean }) => {
          setJoined(Boolean(ack?.ok));
          // Whatever happened while there was no connection.
          if (ack?.ok) void refresh();
        });
        if (positions) socket.emit('admin:follow', () => {});
      });
      socket.on('admin:changed', () => {
        soon ??= setTimeout(() => {
          soon = undefined;
          void refresh();
        }, GATHER);
      });
      socket.on('admin:tracking', (data: unknown) => {
        const next = trackingSchema.safeParse(data);
        if (next.success) latest.current?.tracking(next.data);
      });
      socket.on('admin:rider', (data: unknown) => {
        const next = freeRider.safeParse(data);
        if (next.success) latest.current?.rider(next.data);
      });
      socket.on('disconnect', retry);
      socket.on('connect_error', retry);
    };
    const back = () => void refresh();
    void open();
    document.addEventListener('visibilitychange', back);
    return () => {
      over = true;
      clearTimeout(again);
      clearTimeout(soon);
      document.removeEventListener('visibilitychange', back);
      close();
    };
  }, [refresh, positions]);

  useEffect(() => {
    const timer = setInterval(() => void refresh(), joined ? NET : POLL);
    return () => clearInterval(timer);
  }, [refresh, joined]);
  return lost ? 'stale' : joined ? 'live' : 'polling';
}
