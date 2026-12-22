import { Redirect, useRouter } from 'expo-router';
import { Store } from 'lucide-react-native';
import { Notice } from '@/components/states';
import { Screen } from '@/components/ui';
import { t } from '@/i18n';
import { homeFor } from '@/lib/go';
import { useRole, useSession } from '@/stores/session';

/** Stands in until the business screens are built in Phase 6. */
export default function BusinessHome() {
  const router = useRouter();
  const role = useRole();
  const me = useSession((s) => s.me);
  if (role !== 'business') return <Redirect href={me ? homeFor(me) : '/'} />;
  return (
    <Screen title={t('role.business')} back={false}>
      <Notice
        icon={Store}
        title={t('roles.soonTitle', { role: t('role.business') })}
        body={t('roles.soonBody')}
        action={{ label: t('roles.title'), go: () => router.push('/roles') }}
      />
    </Screen>
  );
}
