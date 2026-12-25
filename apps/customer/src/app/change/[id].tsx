import { api, ApiError } from '@kiosk/api-client';
import { Screen, Text } from '@kiosk/ui';
import { Bones, Loaded } from '@kiosk/ui/states';
import { customerOrder, type CustomerOrder, type RecipientBody } from '@kiosk/validation';
import { useMutation, useQueryClient } from '@tanstack/react-query';
import { useLocalSearchParams, useRouter } from 'expo-router';
import { useState } from 'react';
import { CodeSheet } from '@/components/code';
import { PersonForm } from '@/components/person';
import { t } from '@/i18n';
import { useOrder } from '@/lib/data';

/** Corrects who receives an order already placed, or how to find them. The server decides what may still change. */
export default function ChangeScreen() {
  const { id } = useLocalSearchParams<{ id: string }>();
  const order = useOrder(id);
  if (order.data?.recipient?.canChange && order.data.address) return <Change order={order.data} />;
  return (
    <Screen title={t('change.title')}>
      <Loaded query={order} bones={<Bones of="row" />}>
        {() => <Text>{t('change.late')}</Text>}
      </Loaded>
    </Screen>
  );
}

function Change({ order }: { order: CustomerOrder }) {
  const router = useRouter();
  const client = useQueryClient();
  const [asking, setAsking] = useState(false);
  const change = useMutation({
    mutationFn: ({ code, body: { keep: _keep, ...body } }: { body: RecipientBody; code?: string }) =>
      api('PUT', `/v1/customer/orders/${order.id}/recipient`, customerOrder, {
        ...body,
        ...(code && { code }),
      }),
    onSuccess: (now) => {
      client.setQueryData(['orders', order.id], now);
      void client.invalidateQueries({ queryKey: ['orders'] });
      router.back();
    },
    onError: (e) => {
      if (e instanceof ApiError && e.code === 'CONFIRM_NEEDED') setAsking(true);
    },
  });
  const { recipient: r, address: a } = order;
  return (
    <>
      <PersonForm
        title={t('change.title')}
        saved={{ ...a!, name: r!.name, phone: r!.phone, altPhone: r!.altPhone }}
        estateFixed
        save={t('change.save')}
        busy={change.isPending && !asking}
        error={asking ? null : change.error}
        onSave={(body) => change.mutate({ body })}
      >
        <Text v="small">{t('change.note')}</Text>
      </PersonForm>
      {asking && (
        <CodeSheet
          busy={change.isPending}
          error={
            change.error instanceof ApiError && change.error.code === 'CONFIRM_NEEDED' ? null : change.error
          }
          onCode={(code) => change.mutate({ body: change.variables!.body, code })}
          onClose={() => {
            setAsking(false);
            change.reset();
          }}
        />
      )}
    </>
  );
}
