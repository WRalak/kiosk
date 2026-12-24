import { api } from '@kiosk/api-client';
import { usePolled } from '@kiosk/api-client/query';
import { Button, Card, colors, Divider, ErrorText, Line, Row, Screen, Text } from '@kiosk/ui';
import { MessageCircle, Users } from '@kiosk/ui/icons';
import { shareOnWhatsApp } from '@kiosk/ui/share';
import { Bones, Loaded, message, Notice } from '@kiosk/ui/states';
import { formatMoney } from '@kiosk/utilities';
import { groupResponse, okResponse, type Group } from '@kiosk/validation';
import { useMutation, useQueryClient } from '@tanstack/react-query';
import { useLocalSearchParams, useRouter } from 'expo-router';
import { t } from '@/i18n';
import { fromGroup, toItems } from '@/lib/basket';
import { useProducts, useStore } from '@/lib/data';
import { useBasket } from '@/stores/basket';

/** One shop, several people choosing, and one person who pays and gets the delivery. */
export default function GroupOrder() {
  const { code } = useLocalSearchParams<{ code: string }>();
  const group = usePolled(
    ['group', code],
    () => api('GET', `/v1/customer/groups/${encodeURIComponent(code)}`, groupResponse),
    10_000,
  );
  return (
    <Screen title={t('group.title')}>
      <Loaded query={group} bones={<Bones of="row" count={3} />}>
        {(g) => <Detail group={g} />}
      </Loaded>
    </Screen>
  );
}

function Detail({ group: g }: { group: Group }) {
  const router = useRouter();
  const client = useQueryClient();
  const basket = useBasket();
  const store = useStore(g.businessId).data;
  const products = useProducts(g.businessId).data?.products;
  const path = `/v1/customer/groups/${g.code}`;
  const settled = {
    onSuccess: (data: Group) => client.setQueryData(['group', g.code], data),
    onError: () => void client.invalidateQueries({ queryKey: ['group', g.code] }),
  };
  const put = useMutation({
    mutationFn: (items: ReturnType<typeof toItems>) => api('PUT', `${path}/items`, groupResponse, { items }),
    ...settled,
  });
  const close = useMutation({
    mutationFn: () => api('POST', `${path}/close`, groupResponse),
    onSuccess: (closed) => {
      client.setQueryData(['group', g.code], closed);
      if (!store || !products) return;
      const shop = { id: store.id, name: store.name, cover: store.cover };
      basket.replace(fromGroup(closed, products, shop, (name) => t('group.for', { name })));
      router.push('/basket');
    },
  });
  const cancel = useMutation({
    mutationFn: () => api('DELETE', path, okResponse),
    onSuccess: () => router.replace('/home'),
  });

  const mine = g.people.find((p) => p.you)?.items.length ?? 0;
  const open = g.status === 'open';
  const sameShop = basket.shop?.id === g.businessId;
  const error = put.error ?? close.error ?? cancel.error;
  return (
    <>
      <Card tint={colors.yellow}>
        <Text v="small" color={colors.charcoal}>
          {t('group.code')}
        </Text>
        <Text v="h1" selectable style={{ letterSpacing: 4 }} accessibilityLabel={g.code.split('').join(' ')}>
          {g.code}
        </Text>
        <Text v="small" color={colors.charcoal}>
          {`${g.businessName} · ${t('group.host', { name: g.hostName })}`}
        </Text>
        {open && (
          <Button
            icon={MessageCircle}
            label={t('share.whatsapp')}
            onPress={() => void shareOnWhatsApp(t('group.shareText', { shop: g.businessName, code: g.code }))}
          />
        )}
      </Card>
      {!open && !g.host && <Text>{t('group.closed')}</Text>}
      {g.people.length === 0 && <Notice icon={Users} title={t('group.empty')} body={t('group.intro')} />}
      {g.people.map((p, i) => (
        <Card key={i}>
          <Row>
            <Text v="strong" style={{ flex: 1 }}>
              {p.you ? t('group.you') : p.name}
            </Text>
            <Text v="strong">{formatMoney(p.total)}</Text>
          </Row>
          {p.items.map((item, n) => (
            <Line
              key={n}
              label={`${item.qty} × ${[item.name, item.variant, ...item.addons].filter(Boolean).join(' · ')}`}
              value={formatMoney(item.total)}
            />
          ))}
        </Card>
      ))}
      {open && (
        <>
          <Button
            kind="outline"
            label={t('group.choose', { shop: g.businessName })}
            onPress={() => router.push({ pathname: '/store/[id]', params: { id: g.businessId } })}
          />
          {sameShop ? (
            <Button
              kind="orange"
              label={t('group.addMine')}
              busy={put.isPending}
              onPress={() => put.mutate(toItems(basket))}
            />
          ) : (
            basket.shop && <Text v="small">{t('group.otherShop', { shop: g.businessName })}</Text>
          )}
          {mine > 0 && (
            <>
              <Text v="small">{t('group.mineAdded')}</Text>
              <Button kind="quiet" label={t('group.removeMine')} onPress={() => put.mutate([])} />
            </>
          )}
        </>
      )}
      {g.people.length > 0 && (
        <Card>
          <Divider />
          <Line total label={t('group.total')} value={formatMoney(g.total)} />
        </Card>
      )}
      {error && <ErrorText>{message(error)}</ErrorText>}
      {g.host && (
        <>
          {g.people.length > 0 && (
            <Button
              kind="green"
              label={t('group.checkout', { total: formatMoney(g.total) })}
              disabled={!store || !products || !g.total}
              busy={close.isPending}
              onPress={() => close.mutate()}
            />
          )}
          <Button
            kind="quiet"
            label={t('group.cancel')}
            busy={cancel.isPending}
            onPress={() => cancel.mutate()}
          />
        </>
      )}
    </>
  );
}
