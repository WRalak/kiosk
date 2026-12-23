import { useRouter } from 'expo-router';
import { Store } from '@/components/icons';
import { Notice } from '@/components/states';
import { Screen } from '@/components/ui';
import { t } from '@/i18n';

/** An old or mistyped link. */
export default function NotFound() {
  const router = useRouter();
  return (
    <Screen title="">
      <Notice
        icon={Store}
        title={t('lost.title')}
        body={t('lost.body')}
        action={{ label: t('lost.home'), go: () => router.replace('/') }}
      />
    </Screen>
  );
}
