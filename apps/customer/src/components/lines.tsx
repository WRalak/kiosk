import { Card, Divider, font, Row, Stepper, Text } from '@kiosk/ui';
import { ProductPicture } from '@kiosk/ui/product';
import { formatMoney } from '@kiosk/utilities';
import type { quoteResponse } from '@kiosk/validation';
import type { z } from 'zod';
import { Fragment } from 'react';
import { Pressable, View } from 'react-native';
import { t } from '@/i18n';
import { choicesOf } from '@/lib/basket';
import { useBasket } from '@/stores/basket';

/** What is in the basket, to change or take out. The same in the basket and at checkout. */
export function BasketLines({
  quote,
  locked = false,
}: {
  quote: z.output<typeof quoteResponse> | undefined;
  locked?: boolean;
}) {
  const { lines, setQty } = useBasket();
  return (
    <Card>
      {lines.map((line, i) => (
        <Fragment key={line.key}>
          {i > 0 && <Divider />}
          <Row style={{ pointerEvents: locked ? 'none' : 'auto', opacity: locked ? 0.5 : 1 }}>
            <ProductPicture image={line.image} name={line.name} size={56} />
            <View style={{ flex: 1 }}>
              <Text v="strong" style={{ fontFamily: font.semibold }}>
                {line.name}
              </Text>
              {choicesOf(line) !== '' && <Text v="tiny">{choicesOf(line)}</Text>}
              {line.note && <Text v="tiny">“{line.note}”</Text>}
              <Text v="name" style={{ fontFamily: font.heavy, fontSize: 14 }}>
                {formatMoney(quote?.items[i]?.unitPrice ?? line.unitPrice)}
              </Text>
            </View>
            <View style={{ alignItems: 'center' }}>
              <Stepper small qty={line.qty} onChange={(n) => setQty(line.key, n)} />
              <Pressable
                accessibilityRole="button"
                accessibilityLabel={t('basket.removeItem', { name: line.name })}
                onPress={() => setQty(line.key, 0)}
                style={{ minHeight: 40, minWidth: 80, alignItems: 'center', justifyContent: 'center' }}
              >
                <Text v="label" style={{ textDecorationLine: 'underline' }}>
                  {t('basket.remove')}
                </Text>
              </Pressable>
            </View>
          </Row>
        </Fragment>
      ))}
    </Card>
  );
}
