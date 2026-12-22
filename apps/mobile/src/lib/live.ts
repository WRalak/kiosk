import { tracking, type Tracking } from '@kiosk/shared';
import { useQueryClient } from '@tanstack/react-query';
import { useEffect } from 'react';
import { io, type Socket } from 'socket.io-client';
import { api, session } from './api';
import { API_URL } from './config';
import { useRoleKey, useRoleQuery } from './query';

let shared: { token: string; socket: Socket; users: number } | null = null;

/** One live connection per signed-in session, open only while a screen needs it. */
function borrow(token: string): Socket {
  if (shared?.token !== token) {
    shared?.socket.disconnect();
    shared = {
      token,
      users: 0,
      socket: io(API_URL, { path: '/live', transports: ['websocket'], auth: { token } }),
    };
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
  const follow = Boolean(orderId && on);
  const query = useRoleQuery(['tracking', orderId], () => api('GET', `/v1/tracking/${orderId}`, tracking), {
    enabled: follow,
    refetchInterval: 15_000,
  });
  useEffect(() => {
    const token = session.token;
    if (!follow || !token) return;
    const queryKey = JSON.parse(key) as string[];
    const socket = borrow(token);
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
  }, [client, follow, key, orderId]);
  return follow ? query.data : undefined;
}

/** Sends a rider's position. Returns a sender and a way to stop. */
export function openRiderLine() {
  const token = session.token!;
  const socket = borrow(token);
  return {
    send: (at: { lng: number; lat: number }) => {
      if (session.token === token && socket.connected) socket.emit('rider:location', at);
    },
    close: () => giveBack(socket),
  };
}
