import type { DocumentType } from '@kiosk/shared-types';
import { Check, Clock, Motorbike } from '@kiosk/ui/icons';
import { AccountRest, AccountTop } from '@kiosk/authentication/account';
import { Menu, MenuRow, Screen } from '@kiosk/ui';
import { t } from '@/i18n';
import { useRider } from '@/lib/work';

export default function RiderAccount() {
  const rider = useRider().data;
  return (
    <Screen top={18}>
      <AccountTop />
      {rider && (
        <Menu title={t('ride.vehicle')}>
          <MenuRow
            last={!rider.documents.length}
            icon={Motorbike}
            label={[t(`vehicle.${rider.vehicle}`), rider.plate].filter(Boolean).join(' · ')}
            note={t('ride.basedIn', { estate: rider.estate })}
          />
          {rider.documents.map((d, i) => (
            <MenuRow
              key={d.type}
              last={i === rider.documents.length - 1}
              icon={d.verified ? Check : Clock}
              label={t(`doc.${d.type as DocumentType}`)}
              note={t(d.verified ? 'doc.verified' : 'doc.waiting')}
            />
          ))}
        </Menu>
      )}
      <AccountRest />
    </Screen>
  );
}
