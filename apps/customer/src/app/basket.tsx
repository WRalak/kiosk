import { formatMoney } from '@kiosk/utilities';
import { useRouter } from 'expo-router';
import { ShoppingBasket, Tag } from '@kiosk/ui/icons';
import { Fragment, useState } from 'react';
import { Pressable, View } from 'react-native';
import { useSignIn } from '@/components/guest';
import { Totals, useQuote } from '@/components/quote';
import { Cover, ProductPicture } from '@kiosk/ui/product';
import { message, Notice } from '@kiosk/ui/states';
import { Button, Card, colors, Divider, ErrorText, Field, font, Row, Screen, Stepper, Text } from '@kiosk/ui';
import { makeText, t } from '@/i18n';
import { ApiError } from '@kiosk/api-client';
import { choicesOf, itemsTotal } from '@/lib/basket';
import { ClosedCard } from '@kiosk/ui/hours';
import { canOrder, useChosenAddress, useStore } from '@/lib/data';
import { useBasket } from '@/stores/basket';
import { useSession } from '@kiosk/authentication';

/** The server's reasons for not delivering an order it would otherwise take. */
const NO_DELIVERY = ['DELIVERY_NOT_COVERED', 'TOO_FAR', 'NO_DELIVERY'];

export default function Basket() {
  const router = useRouter();
  const basket = useBasket();
  const { signedIn } = useSession();
  const signIn = useSignIn('/basket');
  const { address, recipient } = useChosenAddress();
  const store = useStore(basket.shop?.id, { fresh: true });
  const quote = useQuote('delivery', { addressId: address?.id, recipientId: recipient?.id });
  const [code, setCode] = useState('');

  if (!basket.shop)
    return (
      <Screen title={t('basket.title')}>
        <Notice
          icon={ShoppingBasket}
          title={t('basket.empty')}
          body={t('basket.emptyBody')}
          action={{ label: t('basket.browse'), go: () => router.navigate('/home') }}
        />
      </Screen>
    );

  const minimum = quote.data?.minOrder ?? store.data?.minOrder ?? 0;
  const short = minimum - (quote.data?.subtotal ?? itemsTotal(basket));
  const codeError =
    quote.error instanceof ApiError && basket.code !== '' && quote.error.status === 400 ? quote.error : null;
  // Delivery is off for this address, but the customer can still choose pickup at checkout.
  const collect =
    quote.error instanceof ApiError &&
    NO_DELIVERY.includes(quote.error.code) &&
    store.data?.deliveryModes.includes('pickup') === true;
  const open = canOrder(store.data);
  const applied = basket.code !== '' && quote.data?.code === basket.code && !codeError;

  return (
    <Screen
      title={t('basket.title')}
      footer={
        signedIn ? (
          <Button
            kind="orange"
            label={t('basket.checkout')}
            disabled={
              !open || short > 0 || (!collect && (!quote.data || quote.isPlaceholderData || quote.isError))
            }
            onPress={() => router.push('/checkout')}
          />
        ) : (
          <Button label={t('basket.guest')} onPress={signIn} />
        )
      }
    >
      <Row>
        {store.data && (
          <View style={{ width: 44 }}>
            <Cover business={store.data} height={44} round={12} />
          </View>
        )}
        <View style={{ flex: 1 }}>
          <Text v="name" style={{ fontFamily: font.heavy }}>
            {basket.shop.name}
          </Text>
          {store.data && (
            <Text v="small">{`${t('common.minutes', store.data.minutes)} · ${store.data.estate}`}</Text>
          )}
        </View>
      </Row>
      {store.data && !store.data.openNow && (
        <ClosedCard of={store.data.hours} more={t(open ? 'store.canSchedule' : 'basket.kept')} />
      )}
      <Card>
        {basket.lines.map((line, i) => (
          <Fragment key={line.key}>
            {i > 0 && <Divider />}
            <Row>
              <ProductPicture image={line.image} name={line.name} size={56} />
              <View style={{ flex: 1 }}>
                <Text v="strong" style={{ fontFamily: font.semibold }}>
                  {line.name}
                </Text>
                {choicesOf(line) !== '' && <Text v="tiny">{choicesOf(line)}</Text>}
                {line.note && <Text v="tiny">“{line.note}”</Text>}
                <Text v="name" style={{ fontFamily: font.heavy, fontSize: 14 }}>
                  {formatMoney(quote.data?.items[i]?.unitPrice ?? line.unitPrice)}
                </Text>
              </View>
              <Stepper small qty={line.qty} onChange={(n) => basket.setQty(line.key, n)} />
            </Row>
          </Fragment>
        ))}
      </Card>
      <Field
        label={t('basket.instructions')}
        placeholder={t('basket.instructionsHint')}
        value={basket.instructions}
        onChangeText={basket.setInstructions}
        maxLength={300}
      />
      {signedIn &&
        (applied ? (
          <Card tint={colors.greenTint} pad={12}>
            <Row>
              <Tag size={18} color={colors.greenDark} />
              <Text bold color={colors.greenDark} style={{ flex: 1 }}>
                {t('basket.applied', { code: basket.code })}
              </Text>
              <Text bold color={colors.greenDark}>
                {`− ${formatMoney(quote.data?.codeDiscount ?? 0)}`}
              </Text>
              <Pressable
                accessibilityRole="button"
                hitSlop={14}
                onPress={() => {
                  basket.setCode('');
                  setCode('');
                }}
              >
                <Text v="label" style={{ textDecorationLine: 'underline' }}>
                  {t('basket.removeCode')}
                </Text>
              </Pressable>
            </Row>
          </Card>
        ) : (
          <Row style={{ alignItems: 'flex-end' }}>
            <View style={{ flex: 1 }}>
              <Field
                label={t('basket.code')}
                placeholder="KARIBU"
                value={code}
                onChangeText={(v) => {
                  setCode(v);
                  if (basket.code) basket.setCode('');
                }}
                autoCapitalize="characters"
                autoCorrect={false}
                maxLength={20}
              />
            </View>
            <Button
              kind="outline"
              label={t('basket.apply')}
              disabled={!code.trim()}
              busy={quote.isFetching && basket.code !== ''}
              onPress={() => basket.setCode(code)}
            />
          </Row>
        ))}
      {codeError && <ErrorText>{codeError.fields.code?.[0] ?? message(codeError)}</ErrorText>}
      {quote.error && !codeError && <ErrorText>{message(quote.error)}</ErrorText>}
      {collect && <Text v="small">{t('basket.collect')}</Text>}
      {quote.data?.makeDays && <Text v="small">{makeText(quote.data.makeDays)}</Text>}
      <Totals quote={quote.data} />
      {short > 0 && (
        <Text v="small" color={colors.orangeText}>
          {t('basket.minimum', { amount: formatMoney(short), min: formatMoney(minimum) })}
        </Text>
      )}
    </Screen>
  );
}
