import { useRouter } from 'expo-router';
import { Store } from '@kiosk/ui/icons';
import { Notice } from '@kiosk/ui/states';
import { Screen } from '@kiosk/ui';
import { t } from '@kiosk/ui/i18n';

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
