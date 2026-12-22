import { formatKsh, quoteResponse } from '@kiosk/shared';
import { keepPreviousData } from '@tanstack/react-query';
import { View } from 'react-native';
import type { z } from 'zod';
import { t } from '@/i18n';
import { api } from '@/lib/api';
import { itemsTotal, toItems } from '@/lib/basket';
import { useRoleQuery } from '@/lib/query';
import { useBasket } from '@/stores/basket';
import { useSession } from '@/stores/session';
import { Card, colors, Divider, font, Row, Text } from './ui';

/** The server's price for the basket. Nothing the app adds up is ever charged. */
export function useQuote(fulfilment: 'delivery' | 'pickup', addressId?: string) {
  const basket = useBasket();
  const signedIn = useSession((s) => s.signedIn);
  const body = {
    businessId: basket.shop?.id ?? '',
    items: toItems(basket),
    fulfilment,
    ...(fulfilment === 'delivery' && addressId && { addressId }),
    ...(basket.code && { code: basket.code }),
  };
  return useRoleQuery(['quote', body], () => api('POST', '/v1/customer/orders/quote', quoteResponse, body), {
    enabled: signedIn && basket.lines.length > 0,
    placeholderData: keepPreviousData,
    staleTime: 0,
  });
}

export function TotalRow({ label, value, total = false }: { label: string; value: string; total?: boolean }) {
  return (
    <Row>
      <Text color={total ? colors.charcoal : undefined} style={{ flex: 1 }}>
        {label}
      </Text>
      <Text color={colors.charcoal} style={{ fontFamily: total ? font.bold : font.semibold }}>
        {value}
      </Text>
    </Row>
  );
}

export function Totals({ quote }: { quote: z.output<typeof quoteResponse> | undefined }) {
  const basket = useBasket();
  if (!quote)
    return (
      <Card>
        <TotalRow label={t('basket.items')} value={formatKsh(itemsTotal(basket))} />
        <View>
          <Text v="tiny">{t('basket.guestNote')}</Text>
        </View>
      </Card>
    );
  return (
    <Card>
      <TotalRow label={t('basket.items')} value={formatKsh(quote.subtotal)} />
      <TotalRow label={t('basket.delivery')} value={formatKsh(quote.deliveryFee)} />
      {quote.discount > 0 && (
        <TotalRow label={t('basket.discount')} value={`− ${formatKsh(quote.discount)}`} />
      )}
      <Divider />
      <TotalRow total label={t('basket.total')} value={formatKsh(quote.total)} />
    </Card>
  );
}
