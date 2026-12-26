import { Heart } from '@kiosk/ui/icons';
import { useState } from 'react';
import { BasketButton } from '@/components/basket-button';
import { useSignIn } from '@/components/guest';
import { ProductRow, ShopCard } from '@/components/shop';
import { Bones, Loaded, Notice } from '@kiosk/ui/states';
import { TabHead } from '@kiosk/ui/tabs';
import { Screen, Segments } from '@kiosk/ui';
import { t } from '@/i18n';
import { useFavourites, useSavedProducts } from '@/lib/data';
import { useSession } from '@kiosk/authentication';

export default function Saved() {
  const signedIn = useSession((s) => s.signedIn);
  const signIn = useSignIn();
  const [view, setView] = useState<'businesses' | 'products'>('businesses');
  const businesses = useFavourites();
  const products = useSavedProducts();
  const open = view === 'businesses' ? businesses : products;
  return (
    <Screen
      top={12}
      refresh={signedIn ? { busy: open.isRefetching, go: () => void open.refetch() } : undefined}
    >
      <TabHead title={t('favs.title')}>
        <BasketButton />
      </TabHead>
      {!signedIn ? (
        <Notice icon={Heart} title={t('favs.guest')} action={{ label: t('common.signIn'), go: signIn }} />
      ) : (
        <>
          <Segments
            options={[
              { key: 'businesses', label: t('favs.businesses') },
              { key: 'products', label: t('favs.products') },
            ]}
            value={view}
            onChange={setView}
          />
          {view === 'businesses' ? (
            <Loaded
              query={businesses}
              bones={<Bones of="shop" count={2} />}
              isEmpty={(d) => !d.businesses.length}
              empty={<Notice icon={Heart} title={t('favs.none')} body={t('favs.noneBody')} />}
            >
              {(d) => d.businesses.map((b) => <ShopCard key={b.id} business={b} showOffer={false} />)}
            </Loaded>
          ) : (
            <Loaded
              query={products}
              bones={<Bones of="row" count={3} />}
              isEmpty={(d) => !d.products.length}
              empty={<Notice icon={Heart} title={t('favs.noProducts')} body={t('favs.noProductsBody')} />}
            >
              {(d) => d.products.map((p) => <ProductRow key={p.id} product={p} />)}
            </Loaded>
          )}
        </>
      )}
    </Screen>
  );
}
