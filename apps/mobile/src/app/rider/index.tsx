import { Redirect, useRouter } from 'expo-router';
import { Motorbike } from 'lucide-react-native';
import { Notice } from '@/components/states';
import { Screen } from '@/components/ui';
import { t } from '@/i18n';
import { homeFor } from '@/lib/go';
import { useRole, useSession } from '@/stores/session';

/** Stands in until the rider screens are built in Phase 6. */
export default function RiderHome() {
  const router = useRouter();
  const role = useRole();
  const me = useSession((s) => s.me);
  if (role !== 'rider') return <Redirect href={me ? homeFor(me) : '/'} />;
  return (
    <Screen title={t('role.rider')} back={false}>
      <Notice
        icon={Motorbike}
        title={t('roles.soonTitle', { role: t('role.rider') })}
        body={t('roles.soonBody')}
        action={{ label: t('roles.title'), go: () => router.push('/roles') }}
      />
    </Screen>
  );
}
