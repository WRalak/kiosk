import { IconButton } from '@kiosk/ui';
import { ShoppingBasket } from '@kiosk/ui/icons';
import { Count } from '@kiosk/ui/tabs';
import { useRouter } from 'expo-router';
import { View } from 'react-native';
import { countItems, t } from '@/i18n';
import { itemCount } from '@/lib/basket';
import { useBasket } from '@/stores/basket';

/** The way to the basket, in the same corner of every tab. */
export function BasketButton() {
  const router = useRouter();
  const items = useBasket(itemCount);
  return (
    <View>
      <IconButton
        icon={ShoppingBasket}
        size={24}
        label={items ? `${t('basket.title')}, ${countItems(items)}` : t('basket.title')}
        onPress={() => router.push('/basket')}
      />
      {/* Over the button, which still gets the press. */}
      <View style={{ position: 'absolute', top: 9, left: 11, pointerEvents: 'none' }}>
        <Count n={items} />
      </View>
    </View>
  );
}
