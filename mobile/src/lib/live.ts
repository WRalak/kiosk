import { tracking, type Tracking } from '@kiosk/validation';
import { useQueryClient } from '@tanstack/react-query';
import { useEffect } from 'react';
import { io, type Socket } from 'socket.io-client';
import { api, session, swapKeys } from './api';
import { API_URL } from './config';
import { usePolled, useRoleKey } from './query';
import { useSession } from '@/stores/session';

let shared: { who: string; socket: Socket; users: number } | null = null;

/** One live connection per signed-in session, open only while a screen needs it. */
function borrow(who: string): Socket {
  if (shared?.who !== who) {
    shared?.socket.disconnect();
    const socket = io(API_URL, {
      path: '/live',
      transports: ['websocket'],
      // Asked for each time it connects, because the key is swapped often.
      auth: (send) => send({ token: session.token }),
      reconnectionDelay: 1000,
      reconnectionDelayMax: 30_000,
    });
    // Refused for an old key: swap it and try once more.
    let swapped = false;
    socket.on('connect', () => (swapped = false));
    socket.on('connect_error', () => {
      if (socket.active || swapped || !session.token) return;
      swapped = true;
      void swapKeys().then(
        (good) => good && shared?.socket === socket && socket.connect(),
        () => {},
      );
    });
    shared = { who, users: 0, socket };
  }
  shared.users++;
  return shared.socket;
}
function giveBack(socket: Socket) {
  if (shared?.socket !== socket) return;
  if (--shared.users === 0) {
    socket.disconnect();
    shared = null;
  }
}

/** Follows one order. The server decides who may; polling covers for a connection that can't open. */
export function useTracking(orderId: string | undefined, on = true): Tracking | undefined {
  const client = useQueryClient();
  const roleKey = useRoleKey();
  const key = JSON.stringify(roleKey('tracking', orderId));
  const who = useSession((s) => (s.signedIn ? s.me?.id : undefined));
  const follow = Boolean(orderId && on);
  const query = usePolled(
    ['tracking', orderId],
    () => api('GET', `/v1/tracking/${orderId}`, tracking),
    15_000,
    { enabled: follow },
  );
  useEffect(() => {
    if (!follow || !who) return;
    const queryKey = JSON.parse(key) as string[];
    const socket = borrow(who);
    const join = () => socket.emit('order:follow', orderId);
    const show = (raw: unknown) => {
      const next = tracking.safeParse(raw);
      if (!next.success || next.data.orderId !== orderId) return;
      const before = client.getQueryData<Tracking>(queryKey);
      client.setQueryData(queryKey, next.data);
      if (before && before.status !== next.data.status)
        void client.invalidateQueries({ queryKey: [queryKey[0], 'orders'] });
    };
    socket.on('connect', join);
    socket.on('order:tracking', show);
    if (socket.connected) join();
    return () => {
      socket.emit('order:leave', orderId);
      socket.off('connect', join);
      socket.off('order:tracking', show);
      giveBack(socket);
    };
  }, [client, follow, key, orderId, who]);
  return follow ? query.data : undefined;
}

/** Sends a rider's position. Returns a sender, which says whether it could, and a way to stop. */
export function openRiderLine(who: string) {
  const socket = borrow(who);
  return {
    send: (at: { lng: number; lat: number }): boolean => {
      if (!socket.connected) return false;
      socket.emit('rider:location', at);
      return true;
    },
    close: () => giveBack(socket),
  };
}
