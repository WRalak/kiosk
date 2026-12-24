import { STAFF_ACCESS, type StaffRole } from '@kiosk/shared-types';
import { formatPhone } from '@kiosk/utilities';
import { normalisePhone, staffResponse } from '@kiosk/validation';
import { Plus } from '@/components/icons';
import { useState } from 'react';
import { View } from 'react-native';
import { Pick } from '@/components/form';
import { Bones, Loaded, message } from '@/components/states';
import {
  Badge,
  Button,
  Card,
  Confirm,
  ErrorText,
  Field,
  Picture,
  Row,
  Screen,
  Sheet,
  Text,
} from '@/components/ui';
import { t } from '@/i18n';
import { api } from '@/lib/api';
import { avatars } from '@/lib/art';
import { useRoleQuery } from '@/lib/query';
import { useAct } from '@/lib/work';

const HIRED = ['manager', 'cashier', 'order_manager', 'inventory_manager'] as const;
type Hired = (typeof HIRED)[number];
const PATH = '/v1/business/staff';
const canOpen = (role: StaffRole) =>
  role === 'owner' ? t('access.everything') : STAFF_ACCESS[role].map((p) => t(`access.${p}`)).join(' · ');

export default function Staff() {
  const staff = useRoleQuery(['staff'], () => api('GET', PATH, staffResponse));
  const [editing, setEditing] = useState<{ id: string | null; name: string; role: Hired } | null>(null);
  const [phone, setPhone] = useState('');
  const [removing, setRemoving] = useState(false);
  const close = () => {
    setEditing(null);
    setRemoving(false);
    setPhone('');
  };
  const save = useAct(
    ({ id, role }: { id: string | null; role: Hired }) =>
      id
        ? api('PATCH', `${PATH}/${id}`, staffResponse, { staffRole: role })
        : api('POST', PATH, staffResponse, { phone, staffRole: role }),
    ['staff'],
    close,
  );
  const remove = useAct((id: string) => api('DELETE', `${PATH}/${id}`, staffResponse), ['staff'], close);
  const edit = (next: typeof editing) => {
    save.reset();
    remove.reset();
    setEditing(next);
  };
  return (
    <Screen
      title={t('staffPage.title')}
      footer={
        <Button
          kind="yellow"
          icon={Plus}
          label={t('staffPage.add')}
          onPress={() => edit({ id: null, name: '', role: 'order_manager' })}
        />
      }
    >
      <Text>{t('staffPage.intro')}</Text>
      <Loaded query={staff} bones={<Bones of="row" count={3} />}>
        {(d) =>
          d.staff.map((s) => (
            <Card key={s.id}>
              <Row>
                <Picture source={avatars.customer} size={40} round={20} />
                <View style={{ flex: 1 }}>
                  <Text v="strong">{s.you ? t('staffPage.you', { name: s.name }) : s.name}</Text>
                  <Text v="tiny">{formatPhone(s.phone)}</Text>
                </View>
                <Badge label={t(`staff.${s.staffRole}`)} tone={s.staffRole === 'owner' ? 'navy' : 'sand'} />
              </Row>
              <Text v="small">{canOpen(s.staffRole)}</Text>
              {s.staffRole !== 'owner' && (
                <Button
                  small
                  kind="quiet"
                  label={t('common.change')}
                  onPress={() => edit({ id: s.id, name: s.name, role: s.staffRole as Hired })}
                />
              )}
            </Card>
          ))
        }
      </Loaded>
      {editing && (
        <Sheet open onClose={close} title={editing.id ? editing.name : t('staffPage.add')}>
          {!editing.id && (
            <Field
              label={t('phone.label')}
              note={t('staffPage.phoneNote')}
              value={phone}
              onChangeText={setPhone}
              keyboardType="phone-pad"
              maxLength={17}
            />
          )}
          <Pick
            options={HIRED.map((key) => ({ key, label: t(`staff.${key}`) }))}
            on={[editing.role]}
            onPick={(role) => setEditing({ ...editing, role })}
          />
          <Text v="small">{t('staffPage.canOpen', { list: canOpen(editing.role) })}</Text>
          {(save.error ?? remove.error) && <ErrorText>{message(save.error ?? remove.error)}</ErrorText>}
          <Button
            label={t(editing.id ? 'common.save' : 'staffPage.add')}
            disabled={!editing.id && !normalisePhone(phone)}
            busy={save.isPending}
            onPress={() => save.mutate(editing)}
          />
          {editing.id && (
            <Button kind="outline" label={t('staffPage.remove')} onPress={() => setRemoving(true)} />
          )}
          <Confirm
            open={removing}
            title={t('staffPage.removeTitle', { name: editing.name })}
            body={t('staffPage.removeBody')}
            yes={t('staffPage.remove')}
            busy={remove.isPending}
            onYes={() => remove.mutate(editing.id!)}
            onClose={() => setRemoving(false)}
          />
        </Sheet>
      )}
    </Screen>
  );
}
