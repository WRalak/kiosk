import { Heart } from 'lucide-react-native';
import { useSignIn } from '@/components/guest';
import { ShopCard } from '@/components/shop';
import { Bones, Loaded, Notice } from '@/components/states';
import { Screen, Text } from '@/components/ui';
import { t } from '@/i18n';
import { useFavourites } from '@/lib/data';
import { useSession } from '@/stores/session';

export default function Favourites() {
  const signedIn = useSession((s) => s.signedIn);
  const signIn = useSignIn();
  const favourites = useFavourites();
  return (
    <Screen
      top={18}
      refresh={signedIn ? { busy: favourites.isRefetching, go: () => void favourites.refetch() } : undefined}
    >
      <Text v="h1">{t('favs.title')}</Text>
      {signedIn ? (
        <Loaded
          query={favourites}
          bones={<Bones of="shop" count={2} />}
          isEmpty={(d) => !d.businesses.length}
          empty={<Notice icon={Heart} title={t('favs.none')} body={t('favs.noneBody')} />}
        >
          {(d) => d.businesses.map((b) => <ShopCard key={b.id} business={b} showOffer={false} />)}
        </Loaded>
      ) : (
        <Notice icon={Heart} title={t('favs.guest')} action={{ label: t('common.signIn'), go: signIn }} />
      )}
    </Screen>
  );
}
