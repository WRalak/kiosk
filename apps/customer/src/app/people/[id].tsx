import { api } from '@kiosk/api-client';
import { Button, Confirm, ErrorText, Screen } from '@kiosk/ui';
import { Bones, Loaded, message } from '@kiosk/ui/states';
import { okResponse, recipient, type Recipient, type RecipientBody } from '@kiosk/validation';
import { useMutation, useQueryClient } from '@tanstack/react-query';
import { useLocalSearchParams, useRouter } from 'expo-router';
import { useState } from 'react';
import { PersonForm } from '@/components/person';
import { t } from '@/i18n';
import { useRecipients } from '@/lib/data';
import { usePlace } from '@/stores/place';

/** `/people/new` adds someone; any other id edits them. */
export default function PersonScreen() {
  const { id } = useLocalSearchParams<{ id: string }>();
  const people = useRecipients();
  if (id === 'new') return <Person />;
  const saved = people.data?.recipients.find((r) => r.id === id);
  if (saved) return <Person saved={saved} />;
  return (
    <Screen title={t('person.title')}>
      <Loaded query={people} bones={<Bones of="row" />} isEmpty={() => true} empty={null}>
        {() => null}
      </Loaded>
    </Screen>
  );
}

function Person({ saved }: { saved?: Recipient }) {
  const router = useRouter();
  const client = useQueryClient();
  const { recipientId, sendTo, toMe } = usePlace();
  const [removing, setRemoving] = useState(false);
  const save = useMutation({
    mutationFn: (body: RecipientBody) =>
      api(saved ? 'PUT' : 'POST', `/v1/customer/recipients${saved ? `/${saved.id}` : ''}`, recipient, {
        ...body,
        keep: saved?.keep ?? body.keep,
        // A pin saved before stays, unless a new one takes its place.
        ...(!body.location &&
          saved?.location &&
          body.estate === saved.estate && { location: saved.location }),
      }),
    onSuccess: async (r) => {
      await client.invalidateQueries({ queryKey: ['recipients'] });
      sendTo(r);
      // Their place decides which shops can deliver, and for how much.
      for (const list of ['store', 'businesses', 'favourites', 'products', 'ads'])
        void client.invalidateQueries({ queryKey: [list] });
      router.back();
    },
  });
  const remove = useMutation({
    mutationFn: () => api('DELETE', `/v1/customer/recipients/${saved!.id}`, okResponse),
    onSuccess: async () => {
      if (recipientId === saved?.id) toMe();
      await client.invalidateQueries({ queryKey: ['recipients'] });
      router.back();
    },
    onSettled: () => setRemoving(false),
  });
  return (
    <PersonForm
      title={t(saved ? 'person.title' : 'people.add')}
      saved={{ ...saved, hasPin: Boolean(saved?.location) }}
      askKeep={!saved}
      save={t('person.save')}
      busy={save.isPending}
      error={save.error}
      onSave={(body) => save.mutate(body)}
    >
      {saved && (
        <>
          {remove.error && <ErrorText>{message(remove.error)}</ErrorText>}
          <Button kind="quiet" label={t('person.remove')} onPress={() => setRemoving(true)} />
          <Confirm
            open={removing}
            title={t('person.removeTitle', { name: saved.name })}
            body={t('person.removeBody')}
            yes={t('person.remove')}
            busy={remove.isPending}
            onYes={() => remove.mutate()}
            onClose={() => setRemoving(false)}
          />
        </>
      )}
    </PersonForm>
  );
}
