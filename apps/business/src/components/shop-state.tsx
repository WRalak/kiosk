import { styles } from '@kiosk/ui';
import { OpenBadge, stateName } from '@kiosk/ui/hours';
import { useRouter } from 'expo-router';
import { Pressable } from 'react-native';
import { t } from '@/i18n';
import { useShop } from '@/lib/work';

/** Whether customers can order now, in the same corner of every tab. Opens the hours, where it is changed. */
export function ShopState() {
  const router = useRouter();
  const status = useShop().data?.hours.status;
  if (!status) return null;
  return (
    <Pressable
      accessibilityRole="button"
      accessibilityLabel={`${stateName(status)}. ${t('shop.hours')}`}
      onPress={() => router.push('/hours')}
      style={({ pressed }) => [{ minHeight: 44, justifyContent: 'center' }, pressed && styles.pressed]}
    >
      <OpenBadge status={status} />
    </Pressable>
  );
}
