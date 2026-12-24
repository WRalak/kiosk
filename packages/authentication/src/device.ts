import * as Crypto from 'expo-crypto';
import { deviceStore } from './token';

let known: Promise<string | null> | undefined;
/**
 * A random id made on this phone, sent only while signed out so the server can spot one phone trying many
 * numbers. It isn't the phone's own id and says nothing about its owner.
 */
export const deviceId = () =>
  (known ??= (async () => {
    const saved = await deviceStore.get();
    if (saved) return saved;
    const id = Crypto.randomUUID();
    await deviceStore.set(id);
    return id;
  })().catch(() => {
    known = undefined;
    return null;
  }));
