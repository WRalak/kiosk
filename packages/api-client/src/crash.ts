import { crashBody, okResponse } from '@kiosk/validation';
import Constants from 'expo-constants';
import { Platform } from 'react-native';
import { api } from '.';
import { APP } from './config';

let sent = 0;
const seen = new Set<string>();

/** Tells KIOSK that the app broke. No name, number or address is sent, and each problem only once per start. */
export function reportCrash(error: unknown, screen?: string): void {
  const { message, stack } = error instanceof Error ? error : new Error(String(error));
  if (seen.has(message) || sent >= 5) return;
  seen.add(message);
  sent++;
  const body = crashBody.safeParse({
    source: 'app',
    app: APP,
    message: message.slice(0, 500) || 'Unknown error',
    stack: stack?.slice(0, 4000),
    // Ids are taken out of the address.
    screen: screen?.replace(/[0-9a-f]{24}/g, ':id').slice(0, 100),
    version: Constants.expoConfig?.version,
    platform: `${Platform.OS} ${String(Platform.Version ?? '')}`.trim().slice(0, 40),
  });
  if (body.success) void api('POST', '/v1/crashes', okResponse, body.data).catch(() => {});
}

interface ErrorUtils {
  getGlobalHandler(): (error: unknown, fatal?: boolean) => void;
  setGlobalHandler(handler: (error: unknown, fatal?: boolean) => void): void;
}

/** Errors outside a screen, such as in a button press. React Native still does what it always did with them. */
export function watchForCrashes(): void {
  const utils = (globalThis as { ErrorUtils?: ErrorUtils }).ErrorUtils;
  if (!utils) return;
  const before = utils.getGlobalHandler();
  utils.setGlobalHandler((error, fatal) => {
    reportCrash(error);
    before(error, fatal);
  });
}
