/** Browsers aren't a KIOSK platform; the preview has no push. */
export const pushSupported = false;
export const askForPush = async (): Promise<string | null> => null;
export const usePushTaps = () => {};
