import type { Role } from '@kiosk/shared-types';
import { Redirect, useRouter } from 'expo-router';
import { Motorbike } from '@/components/icons';
import { Pressable, View } from 'react-native';
import { Button, colors, Picture, Screen, Text } from '@/components/ui';
import { t } from '@/i18n';
import { logo, roleArt } from '@/lib/art';
import { homeFor } from '@/lib/go';
import { useSession } from '@/stores/session';

function RoleCard({ role, onPress }: { role: Role; onPress: () => void }) {
  const [tint, ink] = {
    customer: [colors.orange, colors.charcoal],
    business: [colors.yellow, colors.charcoal],
    rider: [colors.greenDark, colors.white],
  }[role] as [string, string];
  return (
    <Pressable
      accessibilityRole="button"
      onPress={onPress}
      style={{
        flexDirection: 'row',
        alignItems: 'center',
        gap: 14,
        padding: 16,
        borderRadius: 22,
        backgroundColor: tint,
      }}
    >
      {role === 'rider' ? (
        <View
          style={{
            width: 48,
            height: 48,
            borderRadius: 14,
            backgroundColor: colors.green,
            alignItems: 'center',
            justifyContent: 'center',
          }}
        >
          <Motorbike size={26} color={colors.white} />
        </View>
      ) : (
        <Picture source={roleArt[role]} size={48} round={14} />
      )}
      <View style={{ flex: 1 }}>
        <Text v="title" color={ink}>
          {t(`role.${role}`)}
        </Text>
        <Text v="small" color={ink} style={{ marginTop: 2, lineHeight: 18 }}>
          {t(`role.${role}.about`)}
        </Text>
      </View>
    </Pressable>
  );
}

export default function Welcome() {
  const router = useRouter();
  const { signedIn, me, browsing, set } = useSession();
  if (signedIn) return <Redirect href={homeFor(me)} />;
  if (browsing) return <Redirect href="/customer/home" />;
  const start = (intent: Role) => {
    set({ intent, returnTo: null });
    router.push('/auth/phone');
  };
  return (
    <Screen top={48}>
      <Picture
        source={logo}
        size={64}
        round={18}
        accessible
        accessibilityLabel="KIOSK"
        style={{ backgroundColor: 'transparent' }}
      />
      <Text v="display" style={{ marginTop: 6 }}>
        {t('app.tagline')}
      </Text>
      <Text style={{ fontSize: 15, lineHeight: 22 }}>{t('welcome.intro')}</Text>
      <RoleCard
        role="customer"
        onPress={() => {
          set({ browsing: true });
          router.replace('/customer/home');
        }}
      />
      <RoleCard role="business" onPress={() => start('business')} />
      <RoleCard role="rider" onPress={() => start('rider')} />
      <View style={{ flex: 1 }} />
      <Button kind="outline" label={t('welcome.login')} onPress={() => start('customer')} />
      <Text v="tiny" center>
        {t('welcome.terms')}
      </Text>
    </Screen>
  );
}
