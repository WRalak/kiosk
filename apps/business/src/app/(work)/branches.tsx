import { api } from '@kiosk/api-client';
import { useAct, useLoad } from '@kiosk/api-client/query';
import { useSession } from '@kiosk/authentication';
import { here } from '@kiosk/shared-types';
import { Badge, Button, Card, colors, ErrorText, Field, Row, Screen, Sheet, Text } from '@kiosk/ui';
import { EstatePick } from '@kiosk/ui/place';
import { Bones, Loaded, message } from '@kiosk/ui/states';
import { formatPhone } from '@kiosk/utilities';
import { branchesResponse, normalisePhone } from '@kiosk/validation';
import { useQueryClient } from '@tanstack/react-query';
import { useState } from 'react';
import { View } from 'react-native';
import { t } from '@/i18n';
import { useCan } from '@/lib/work';

/** Every branch has its own stock, staff and orders. The app shows one at a time. */
export default function Branches() {
  const client = useQueryClient();
  const owner = useCan('staff');
  const list = useLoad(['branches'], () => api('GET', '/v1/business/branches', branchesResponse));
  const [adding, setAdding] = useState(false);
  const open = useAct(
    (id: string) => api('POST', `/v1/business/branches/${id}/open`, branchesResponse),
    [],
    // Everything on this phone was about the other branch.
    () => void client.resetQueries(),
  );
  return (
    <Screen
      title={t('branch.title')}
      footer={owner && <Button kind="yellow" label={t('branch.add')} onPress={() => setAdding(true)} />}
    >
      <Text>{t('branch.intro')}</Text>
      {open.error && <ErrorText>{message(open.error)}</ErrorText>}
      <Loaded query={list} bones={<Bones of="row" count={2} />}>
        {(d) =>
          d.branches.map((b) => (
            <Card key={b.id} border={b.current ? colors.yellow : 'transparent'}>
              <Row>
                <View style={{ flex: 1 }}>
                  <Text v="strong">{b.name}</Text>
                  <Text v="small">{[b.estate, b.main && t('branch.main')].filter(Boolean).join(' · ')}</Text>
                </View>
                <Badge
                  tone={b.status === 'active' ? (b.open ? 'green' : 'sand') : 'orange'}
                  label={t(
                    b.status === 'pending' ? 'branch.pending' : b.open ? 'hours.open' : 'hours.closed',
                  )}
                />
              </Row>
              {b.current ? (
                <Text v="small">{t('branch.here')}</Text>
              ) : (
                b.status !== 'pending' && (
                  <Button
                    small
                    kind="outline"
                    label={t('branch.open')}
                    busy={open.isPending && open.variables === b.id}
                    onPress={() => open.mutate(b.id)}
                  />
                )
              )}
            </Card>
          ))
        }
      </Loaded>
      {adding && <NewBranch onClose={() => setAdding(false)} />}
    </Screen>
  );
}

function NewBranch({ onClose }: { onClose: () => void }) {
  const me = useSession((s) => s.me);
  const [name, setName] = useState('');
  const [estate, setEstate] = useState<string>();
  const [landmark, setLandmark] = useState('');
  const [phone, setPhone] = useState(me ? formatPhone(me.phone) : '');
  const good = normalisePhone(phone);
  const send = useAct(
    () => api('POST', '/v1/business/branches', branchesResponse, { name, estate, landmark, phone }),
    ['branches'],
    onClose,
  );
  return (
    <Sheet open onClose={onClose} title={t('branch.add')}>
      <Text v="small">{t('branch.addNote')}</Text>
      <Field label={t('branch.name')} value={name} onChangeText={setName} maxLength={80} />
      <EstatePick label={t('address.estate')} accent="dark" value={estate} onPick={setEstate} />
      <Field label={t('address.landmark')} value={landmark} onChangeText={setLandmark} maxLength={160} />
      <Field
        label={t('apply.phone')}
        value={phone}
        onChangeText={setPhone}
        keyboardType="phone-pad"
        maxLength={17}
        error={good ? undefined : here().phone.hint}
      />
      {send.error && <ErrorText>{message(send.error)}</ErrorText>}
      <Button
        kind="yellow"
        label={t('branch.send')}
        disabled={name.trim().length < 2 || !estate || landmark.trim().length < 3 || !good}
        busy={send.isPending}
        onPress={() => send.mutate()}
      />
    </Sheet>
  );
}
