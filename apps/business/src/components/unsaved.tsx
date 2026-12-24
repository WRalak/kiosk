import { usePreventRemove } from 'expo-router';
import { useEffect, useRef, useState, type ReactElement } from 'react';
import { t } from '@/i18n';
import { Confirm } from '@kiosk/ui';

/**
 * Asks before leaving a page with changes that aren't saved, whichever way someone leaves. Render `dialog` on
 * the page, and leave through `leave` once the changes are saved.
 */
export function useUnsaved(
  dirty: boolean,
  discard?: () => void,
): { dialog: ReactElement; leave: (go: () => void) => void } {
  const [blocked, setBlocked] = useState<{ go: () => void } | null>(null);
  const [free, setFree] = useState(false);
  const next = useRef<(() => void) | null>(null);
  usePreventRemove(dirty && !free, ({ repeat }) => setBlocked({ go: repeat }));
  useEffect(() => {
    if (!free) return;
    next.current?.();
    next.current = null;
  }, [free]);
  const leave = (go: () => void) => {
    next.current = go;
    setFree(true);
  };
  return {
    leave,
    dialog: (
      <Confirm
        open={blocked !== null}
        title={t('unsaved.title')}
        body={t('unsaved.body')}
        yes={t('unsaved.discard')}
        no={t('unsaved.stay')}
        onYes={() => {
          const go = blocked?.go;
          setBlocked(null);
          discard?.();
          if (go) leave(go);
        }}
        onClose={() => setBlocked(null)}
      />
    ),
  };
}
