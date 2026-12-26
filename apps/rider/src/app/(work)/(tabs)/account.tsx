import type { DocumentType } from '@kiosk/shared-types';
import { Check, Clock, IdCard, Motorbike, Shield } from '@kiosk/ui/icons';
import { AccountRest, AccountTop } from '@kiosk/authentication/account';
import { Menu, MenuRow, Screen } from '@kiosk/ui';
import { TabHead } from '@kiosk/ui/tabs';
import { t } from '@/i18n';
import { useRouter } from 'expo-router';
import { useRider } from '@/lib/work';

export default function RiderAccount() {
  const router = useRouter();
  const rider = useRider().data;
  return (
    <Screen top={12}>
      <TabHead title={t('tab.account')} />
      <AccountTop />
      {rider && (
        <Menu title={t('ride.vehicle')}>
          <MenuRow
            icon={Motorbike}
            label={[t(`vehicle.${rider.vehicle}`), rider.plate].filter(Boolean).join(' · ')}
            note={t('ride.basedIn', { estate: rider.estate })}
            onPress={() => router.push('/details')}
          />
          {rider.documents.map((d) => (
            <MenuRow
              key={d.type}
              icon={d.verified ? Check : Clock}
              label={t(`doc.${d.type as DocumentType}`)}
              note={t(d.verified ? 'doc.verified' : 'doc.waiting')}
              onPress={() => router.push('/details')}
            />
          ))}
          <MenuRow
            last
            icon={IdCard}
            label={t('reg.details')}
            note={t('reg.detailsNote')}
            onPress={() => router.push('/details')}
          />
        </Menu>
      )}
      <Menu title={t('safety.menu')}>
        <MenuRow
          last
          icon={Shield}
          label={t('safety.title')}
          note={t('safety.menuNote')}
          onPress={() => router.push('/safety')}
        />
      </Menu>
      <AccountRest />
    </Screen>
  );
}
