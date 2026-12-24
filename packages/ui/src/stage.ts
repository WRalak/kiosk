import type { Role } from '@kiosk/shared-types';
import type { Tracking } from '@kiosk/validation';
import { t, type SharedKey } from './i18n';

/** The same moment, said the way each person needs it. */
export function stageText(track: Tracking, viewer: Role): string {
  const { stage, etaMinutes: n } = track;
  if (viewer === 'business') {
    if (stage === 'to_pickup') return n ? t('live.business.coming', { n }) : t('live.business.assigned');
    if (stage === 'collecting') return t('live.business.here');
    return n ? t('live.business.collectedEta', { n }) : t('live.business.collected');
  }
  return t(`live.${viewer}.${stage}` as SharedKey, { number: track.number });
}
