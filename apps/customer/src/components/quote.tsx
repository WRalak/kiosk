import { formatMoney } from '@kiosk/utilities';
import { quoteResponse } from '@kiosk/validation';
import { keepPreviousData } from '@tanstack/react-query';
import type { z } from 'zod';
import { t } from '@/i18n';
import { api } from '@kiosk/api-client';
import { itemsTotal, toItems } from '@/lib/basket';
import { useLoad } from '@kiosk/api-client/query';
import { useBasket } from '@/stores/basket';
import { useSession } from '@kiosk/authentication';
import { Card, Divider, Line, Text } from '@kiosk/ui';

/** The server's price for the basket. Nothing the app adds up is ever charged. */
export function useQuote(
  fulfilment: 'delivery' | 'pickup',
  { addressId, recipientId, gift }: { addressId?: string; recipientId?: string; gift?: boolean },
  useCredit = false,
) {
  const basket = useBasket();
  const signedIn = useSession((s) => s.signedIn);
  const body = {
    businessId: basket.shop?.id ?? '',
    items: toItems(basket),
    fulfilment,
    // Priced to wherever it is going, which for someone else is their door and not the buyer's.
    ...(fulfilment === 'delivery' &&
      (recipientId ? { recipientId, gift: gift ?? false } : addressId && { addressId })),
    ...(basket.code && { code: basket.code }),
    useCredit,
  };
  return useLoad(['quote', body], () => api('POST', '/v1/customer/orders/quote', quoteResponse, body), {
    enabled: signedIn && basket.lines.length > 0,
    placeholderData: keepPreviousData,
    staleTime: 0,
  });
}

interface Amounts {
  subtotal: number;
  deliveryFee: number;
  serviceFee: number;
  discount: number;
  credit: number;
}
/** Every part of what a customer pays, the same way everywhere it is shown. */
export const AmountRows = ({ of: a, itemsLine = true }: { of: Amounts; itemsLine?: boolean }) => (
  <>
    {itemsLine && <Line label={t('basket.items')} value={formatMoney(a.subtotal)} />}
    <Line label={t('basket.delivery')} value={formatMoney(a.deliveryFee)} />
    {a.serviceFee > 0 && <Line label={t('basket.service')} value={formatMoney(a.serviceFee)} />}
    {a.discount > 0 && <Line label={t('basket.discount')} value={`− ${formatMoney(a.discount)}`} />}
    {a.credit > 0 && <Line label={t('basket.credit')} value={`− ${formatMoney(a.credit)}`} />}
  </>
);

export function Totals({ quote }: { quote: z.output<typeof quoteResponse> | undefined }) {
  const basket = useBasket();
  const signedIn = useSession((s) => s.signedIn);
  if (!quote)
    return (
      <Card>
        <Line label={t('basket.items')} value={formatMoney(itemsTotal(basket))} />
        {!signedIn && <Text v="tiny">{t('basket.guestNote')}</Text>}
      </Card>
    );
  return (
    <Card>
      <AmountRows of={quote} />
      {quote.surge > 0 && <Text v="tiny">{t('basket.surge', { amount: formatMoney(quote.surge) })}</Text>}
      <Divider />
      <Line total label={t('basket.total')} value={formatMoney(quote.total)} />
    </Card>
  );
}
