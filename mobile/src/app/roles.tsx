import { ROLES, type Role } from '@kiosk/shared-types';
import { useMutation } from '@tanstack/react-query';
import { Redirect, useRouter } from 'expo-router';
import { Motorbike, Search, Store } from '@/components/icons';
import { View } from 'react-native';
import { message } from '@/components/states';
import { Badge, Button, Card, colors, ErrorText, Row, Screen, Text } from '@/components/ui';
import { t } from '@/i18n';
import { homeFor, switchRole } from '@/lib/go';
import { useSession } from '@/stores/session';

const LOOK = {
  customer: { icon: Search, tint: colors.orange, ink: colors.charcoal },
  business: { icon: Store, tint: colors.yellow, ink: colors.charcoal },
  rider: { icon: Motorbike, tint: colors.green, ink: colors.white },
} as const;

export default function Roles() {
  const router = useRouter();
  const { signedIn, me } = useSession();
  const change = useMutation({
    mutationFn: (role: Role) => switchRole(role),
    onSuccess: (next) => {
      if (router.canDismiss()) router.dismissAll();
      router.replace(next);
    },
  });
  if (!signedIn || !me) return <Redirect href="/" />;
  return (
    <Screen
      title={t('roles.title')}
      onBack={() => (router.canGoBack() ? router.back() : router.replace(homeFor(me)))}
    >
      <Text>{t('roles.intro')}</Text>
      {change.error && <ErrorText>{message(change.error)}</ErrorText>}
      {ROLES.map((role) => {
        const grant = me.roles.find((r) => r.role === role);
        const { icon: Icon, tint, ink } = LOOK[role];
        const about = grant?.business
          ? `${grant.business.name} · ${t(`staff.${grant.business.staffRole}`)}`
          : t(`role.${role}.about`);
        const note =
          grant?.status === 'pending'
            ? t('roles.reviewing')
            : grant?.status === 'rejected'
              ? grant.note
              : null;
        return (
          <Card key={role}>
            <Row>
              <View
                style={{
                  width: 44,
                  height: 44,
                  borderRadius: 12,
                  backgroundColor: tint,
                  alignItems: 'center',
                  justifyContent: 'center',
                }}
              >
                <Icon size={22} color={ink} />
              </View>
              <View style={{ flex: 1 }}>
                <Text v="name">{t(`role.${role}`)}</Text>
                <Text v="tiny">{about}</Text>
              </View>
              {grant && (
                <Badge
                  label={t(`roles.${grant.status}`)}
                  tone={grant.status === 'approved' ? 'green' : grant.status === 'pending' ? 'orange' : 'red'}
                />
              )}
            </Row>
            {note && <Text v="small">{note}</Text>}
            {role !== 'customer' && grant?.status !== 'approved' && (
              <Button
                kind={role === 'rider' ? 'green' : 'yellow'}
                label={t(
                  grant?.status === 'pending'
                    ? 'roles.seeStatus'
                    : grant
                      ? 'roles.applyAgain'
                      : role === 'rider'
                        ? 'roles.applyRider'
                        : 'roles.applyBusiness',
                )}
                onPress={() =>
                  router.push(grant?.status === 'pending' ? `/apply/status?role=${role}` : `/apply/${role}`)
                }
              />
            )}
            {grant?.status === 'approved' && (
              <Button
                label={
                  me.activeRole === role
                    ? t('roles.inUse')
                    : t('roles.switchTo', { role: t(`role.${role}`).toLowerCase() })
                }
                kind={me.activeRole === role ? 'quiet' : 'dark'}
                disabled={me.activeRole === role || change.isPending}
                busy={change.isPending && change.variables === role}
                onPress={() => change.mutate(role)}
              />
            )}
          </Card>
        );
      })}
    </Screen>
  );
}
