import { api } from '@kiosk/api-client';
import { APP } from '@kiosk/api-client/config';
import { queryClient } from '@kiosk/api-client/query';
import { Card, colors, Screen, Text } from '@kiosk/ui';
import { t } from '@kiosk/ui/i18n';
import { Bones, Loaded, Notice } from '@kiosk/ui/states';
import { Bell } from '@kiosk/ui/icons';
import { clock, dayName } from '@kiosk/utilities/time';
import { noticesResponse } from '@kiosk/validation';
import { Redirect, useRouter, type Href } from 'expo-router';
import { useEffect } from 'react';
import { Pressable } from 'react-native';
import { useSession } from '..';
import { NOTICES, useNotices } from '../notices';
import { pushTarget } from '../push-target';

/** What KIOSK told this person, for whoever has notifications off or missed one. */
export default function Notices() {
  const router = useRouter();
  const signedIn = useSession((s) => s.signedIn);
  const query = useNotices(signedIn);
  // Once the newest are here: marking them read while they load would hide which are new.
  const unread = query.isFetching ? 0 : (query.data?.unread ?? 0);
  useEffect(() => {
    if (!unread) return;
    // Seen, but still marked on this page until it is opened again.
    void api('POST', '/v1/me/notices/read', noticesResponse).catch(() => undefined);
    return () => void queryClient.invalidateQueries({ queryKey: NOTICES });
  }, [unread]);
  if (!signedIn) return <Redirect href="/" />;
  return (
    <Loaded
      query={query}
      bones={
        <Screen title={t('notices.title')}>
          <Bones of="row" count={4} />
        </Screen>
      }
    >
      {({ notices }) => (
        <Screen
          title={t('notices.title')}
          refresh={{ busy: query.isRefetching, go: () => void query.refetch() }}
        >
          {!notices.length && <Notice icon={Bell} title={t('notices.none')} body={t('notices.noneBody')} />}
          {notices.map((n) => {
            const to = pushTarget(APP, n.path);
            return (
              <Pressable
                key={n.id}
                accessibilityRole={to ? 'button' : undefined}
                disabled={!to}
                onPress={() => to && router.push(to as Href)}
              >
                <Card border={n.read ? undefined : colors.yellow} gap={4}>
                  <Text v="strong">{n.title}</Text>
                  <Text color={colors.charcoal}>{n.body}</Text>
                  <Text v="tiny">{`${dayName(n.at)}, ${clock(n.at)}`}</Text>
                </Card>
              </Pressable>
            );
          })}
        </Screen>
      )}
    </Loaded>
  );
}
