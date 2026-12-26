import { colors, radius, sizes } from '@kiosk/design-tokens';
import { Image, type ImageProps } from 'expo-image';
import { useRouter, useScrollToTop } from 'expo-router';
import { APP } from '@kiosk/api-client/config';
import { ArrowRight, Check, ChevronLeft, ChevronRight, Minus, Plus, X, type LucideIcon } from './icons';
import { useRef, useState, type ComponentRef, type ReactElement, type ReactNode } from 'react';
import {
  ActivityIndicator,
  FlatList,
  KeyboardAvoidingView,
  Modal,
  Platform,
  Pressable,
  RefreshControl,
  ScrollView,
  StyleSheet,
  Switch,
  Text as RNText,
  TextInput,
  View,
  type PressableProps,
  type StyleProp,
  type TextInputProps,
  type TextProps,
  type TextStyle,
  type ViewStyle,
} from 'react-native';
import { useSafeAreaInsets } from 'react-native-safe-area-context';
import { t } from './i18n';

export { colors };

const HEAVY = 'PlusJakartaSans-ExtraBold';
export const font = {
  heavy: HEAVY,
  heading: 'PlusJakartaSans-Bold',
  regular: 'Inter-Regular',
  medium: 'Inter-Medium',
  semibold: 'Inter-SemiBold',
  bold: 'Inter-Bold',
} as const;

const variants = {
  display: { fontFamily: HEAVY, fontSize: 34, lineHeight: 36 },
  h1: { fontFamily: HEAVY, fontSize: 26, lineHeight: 30 },
  h2: { fontFamily: HEAVY, fontSize: 22, lineHeight: 26 },
  h3: { fontFamily: HEAVY, fontSize: 17, lineHeight: 22 },
  title: { fontFamily: HEAVY, fontSize: 18, lineHeight: 22 },
  name: { fontFamily: font.heading, fontSize: 16, lineHeight: 21 },
  strong: { fontFamily: font.bold, fontSize: 16, lineHeight: 21 },
  body: { fontFamily: font.regular, fontSize: 16, lineHeight: 23, color: colors.muted },
  small: { fontFamily: font.regular, fontSize: 14, lineHeight: 20, color: colors.muted },
  tiny: { fontFamily: font.regular, fontSize: 13, lineHeight: 17, color: colors.muted },
  label: { fontFamily: font.semibold, fontSize: 14, lineHeight: 18 },
} satisfies Record<string, TextStyle>;

export function Text({
  v = 'body',
  color,
  center,
  bold,
  style,
  ...props
}: TextProps & { v?: keyof typeof variants; color?: string; center?: boolean; bold?: boolean }) {
  const heading = v === 'display' || v === 'h1' || v === 'h2' || v === 'h3';
  return (
    <RNText
      accessibilityRole={heading ? 'header' : undefined}
      maxFontSizeMultiplier={1.6}
      style={[
        { color: colors.charcoal },
        variants[v],
        center && { textAlign: 'center' },
        bold && { fontFamily: font.bold },
        color ? { color } : null,
        style,
      ]}
      {...props}
    />
  );
}

export const Row = ({
  children,
  gap = 10,
  style,
}: {
  children: ReactNode;
  gap?: number;
  style?: StyleProp<ViewStyle>;
}) => <View style={[{ flexDirection: 'row', alignItems: 'center', gap }, style]}>{children}</View>;

/** Anything that can be pressed. It dims under the finger, so nobody wonders whether the phone noticed. */
export const Press = ({
  style,
  ...props
}: Omit<PressableProps, 'style'> & { style?: StyleProp<ViewStyle> }) => (
  <Pressable
    accessibilityRole="button"
    {...props}
    style={({ pressed }) => [style, pressed && styles.touched]}
  />
);

/** The app's own colour behind whatever is chosen, and what can be read on it. */
export const chosen = {
  customer: { fill: colors.orange, ink: colors.charcoal },
  business: { fill: colors.yellow, ink: colors.charcoal },
  rider: { fill: colors.greenFill, ink: colors.white },
} as const;

export const Divider = () => <View style={{ height: 1, backgroundColor: colors.line }} />;

interface Frame {
  /** Shows the header. Pass an empty string for a back button alone. */
  title?: string;
  back?: boolean;
  onBack?: () => void;
  /** One small thing on the right of the header. */
  action?: ReactNode;
  footer?: ReactNode;
  /** One button over the corner of the page, where a bar would sit on top of the tabs. */
  float?: ReactNode;
  top?: number;
  refresh?: { busy: boolean; go: () => void };
  /** Behind the clock and battery. */
  sky?: string | undefined;
}
function Shell({
  title,
  back,
  onBack,
  action,
  footer,
  float,
  sky,
  children,
}: Frame & { children: ReactNode }) {
  const insets = useSafeAreaInsets();
  const router = useRouter();
  const goBack = onBack ?? (() => (router.canGoBack() ? router.back() : router.replace('/')));
  return (
    <KeyboardAvoidingView
      style={{ flex: 1, backgroundColor: colors.cream }}
      // On Android too: the app draws behind the keyboard, which would otherwise cover the button at the bottom.
      behavior="padding"
    >
      <View style={{ height: insets.top, backgroundColor: sky }} />
      {title !== undefined && (
        <Row gap={8} style={{ paddingHorizontal: 16, paddingTop: 12, paddingBottom: 8, minHeight: 64 }}>
          {back !== false && <IconButton icon={ChevronLeft} label={t('common.back')} onPress={goBack} />}
          <Text v="title" accessibilityRole="header" numberOfLines={1} style={{ flex: 1 }}>
            {title}
          </Text>
          {action}
        </Row>
      )}
      <View style={{ flex: 1 }}>
        {children}
        {float && <View style={styles.float}>{float}</View>}
      </View>
      {footer && <Footer>{footer}</Footer>}
    </KeyboardAvoidingView>
  );
}
const puller = (refresh: Frame['refresh']) =>
  refresh && <RefreshControl refreshing={refresh.busy} onRefresh={refresh.go} tintColor={colors.orange} />;

/** A full screen: optional back header, scrolling middle, optional bar at the bottom. */
export function Screen({
  children,
  top = 16,
  refresh,
  head,
  ...frame
}: Frame & {
  children: ReactNode;
  /** The top of a home page: the app's colour from edge to edge. It scrolls away with the page. */
  head?: { color: string; body: ReactNode };
}) {
  const page = useRef<ComponentRef<typeof ScrollView>>(null);
  // The tab that is already open, pressed again.
  useScrollToTop(page);
  return (
    <Shell {...frame} sky={head?.color}>
      <ScrollView
        ref={page}
        style={{ flex: 1 }}
        contentContainerStyle={{
          flexGrow: 1,
          paddingTop: head ? 0 : top,
          paddingHorizontal: 16,
          paddingBottom: 20,
          gap: 14,
        }}
        keyboardShouldPersistTaps="handled"
        refreshControl={puller(refresh)}
      >
        {head && (
          <View
            style={{
              marginHorizontal: -16,
              paddingTop: 14,
              paddingHorizontal: 16,
              paddingBottom: 18,
              gap: 14,
              borderBottomLeftRadius: 26,
              borderBottomRightRadius: 26,
              backgroundColor: head.color,
            }}
          >
            {head.body}
          </View>
        )}
        {children}
      </ScrollView>
    </Shell>
  );
}

/** A full screen whose middle is a list of any length. Only the rows near the screen are drawn and kept. */
export function ListScreen<T extends { id: string }>({
  data,
  row,
  header,
  empty,
  more,
  top = 16,
  refresh,
  ...frame
}: Frame & {
  data: readonly T[];
  row: (item: T) => ReactElement | null;
  /** Scrolls away with the list. */
  header?: ReactNode;
  /** Shown when there are no rows: loading, offline, failed or nothing found. */
  empty: ReactElement;
  more?: { busy: boolean; go: () => void } | undefined;
}) {
  const page = useRef<FlatList<T>>(null);
  useScrollToTop(page);
  return (
    <Shell {...frame}>
      <FlatList
        ref={page}
        style={{ flex: 1 }}
        data={data}
        keyExtractor={(item) => item.id}
        renderItem={({ item }) => row(item)}
        ListHeaderComponent={<View style={{ gap: 14, paddingBottom: header ? 14 : 0 }}>{header}</View>}
        ListEmptyComponent={<View style={{ gap: 14 }}>{empty}</View>}
        ListFooterComponent={
          <View>
            {more?.busy && (
              <ActivityIndicator
                accessibilityLabel={t('common.loading')}
                color={colors.charcoal}
                style={{ padding: 20 }}
              />
            )}
          </View>
        }
        ItemSeparatorComponent={Gap}
        contentContainerStyle={{
          flexGrow: 1,
          paddingTop: top,
          paddingHorizontal: 16,
          // The last row can be pulled out from under the button.
          paddingBottom: frame.float ? 92 : 20,
        }}
        keyboardShouldPersistTaps="handled"
        refreshControl={puller(refresh)}
        onEndReached={more && !more.busy ? more.go : undefined}
        onEndReachedThreshold={0.8}
        {...listPace}
      />
    </Shell>
  );
}
const Gap = () => <View style={{ height: 14 }} />;
/** Two rows at a time, well ahead of the finger. The smoothest of five settings tried on a slowed-down page. */
export const listPace = {
  initialNumToRender: 8,
  maxToRenderPerBatch: 2,
  updateCellsBatchingPeriod: 30,
  windowSize: 15,
} as const;

export function Footer({ children }: { children: ReactNode }) {
  const insets = useSafeAreaInsets();
  return (
    <View
      style={{
        paddingTop: 12,
        paddingHorizontal: 16,
        paddingBottom: Math.max(18, insets.bottom),
        gap: 8,
        backgroundColor: colors.white,
        borderTopWidth: 1,
        borderColor: colors.line,
      }}
    >
      {children}
    </View>
  );
}

export function IconButton({
  icon: Icon,
  label,
  onPress,
  size = 22,
  color = colors.charcoal,
  style,
}: {
  icon: LucideIcon;
  label: string;
  onPress: () => void;
  size?: number;
  color?: string;
  style?: StyleProp<ViewStyle>;
}) {
  return (
    <Pressable
      accessibilityRole="button"
      accessibilityLabel={label}
      onPress={onPress}
      style={({ pressed }) => [styles.iconButton, style, pressed && styles.pressed]}
    >
      <Icon size={size} color={color} strokeWidth={2} />
    </Pressable>
  );
}

const kinds = {
  dark: { backgroundColor: colors.charcoal, color: colors.white, borderWidth: 0 },
  orange: { backgroundColor: colors.orange, color: colors.charcoal, borderWidth: 0 },
  green: { backgroundColor: colors.greenFill, color: colors.white, borderWidth: 0 },
  yellow: { backgroundColor: colors.yellow, color: colors.charcoal, borderWidth: 0 },
  red: { backgroundColor: colors.red, color: colors.white, borderWidth: 0 },
  outline: {
    backgroundColor: colors.white,
    color: colors.charcoal,
    borderWidth: 1.5,
    borderColor: colors.charcoal,
  },
  quiet: {
    backgroundColor: colors.white,
    color: colors.charcoal,
    borderWidth: 1.5,
    borderColor: colors.line,
  },
} as const;

export function Button({
  label,
  onPress,
  kind = 'dark',
  icon: Icon,
  busy = false,
  disabled = false,
  small = false,
  style,
}: {
  label: string;
  onPress: () => void;
  kind?: keyof typeof kinds;
  icon?: LucideIcon;
  busy?: boolean;
  disabled?: boolean;
  small?: boolean;
  style?: StyleProp<ViewStyle>;
}) {
  const { color, ...box } = kinds[kind];
  const off = busy || disabled;
  return (
    <Pressable
      accessibilityRole="button"
      accessibilityLabel={label}
      accessibilityState={{ disabled: off, busy }}
      disabled={off}
      onPress={onPress}
      style={({ pressed }) => [
        styles.button,
        small ? { minHeight: sizes.touch, paddingHorizontal: 12 } : { minHeight: sizes.primaryButton },
        box,
        style,
        (pressed || disabled) && styles.pressed,
      ]}
    >
      {busy ? (
        <ActivityIndicator color={color} />
      ) : (
        <>
          {Icon && <Icon size={18} color={color} />}
          <RNText
            maxFontSizeMultiplier={1.4}
            style={{
              fontFamily: font.bold,
              fontSize: small ? 15 : 16,
              lineHeight: 20,
              color,
              textAlign: 'center',
            }}
          >
            {label}
          </RNText>
        </>
      )}
    </Pressable>
  );
}

/** With `onPress` the whole card is one button. */
export function Card({
  children,
  onPress,
  label,
  hint,
  tint = colors.white,
  border,
  pad = 14,
  gap = 10,
  style,
}: {
  children: ReactNode;
  tint?: string;
  border?: string;
  pad?: number;
  gap?: number;
  style?: StyleProp<ViewStyle>;
  onPress?: (() => void) | undefined;
  /** What a screen reader says, when the words on the card aren't enough. */
  label?: string;
  hint?: string;
}) {
  const box = [
    { backgroundColor: tint, borderRadius: radius.card, padding: pad, gap },
    border ? { borderWidth: 2, borderColor: border } : null,
    style,
  ];
  return onPress ? (
    <Press accessibilityLabel={label} accessibilityHint={hint} onPress={onPress} style={box}>
      {children}
    </Press>
  ) : (
    <View style={box}>{children}</View>
  );
}

/** A card that acts as a radio button or checkbox. */
export function Choice({
  label,
  detail,
  note,
  on,
  onPress,
  tint = colors.orange,
  many = false,
  children,
}: {
  label: string;
  detail?: string;
  note?: string;
  on: boolean;
  onPress: () => void;
  tint?: string;
  many?: boolean;
  children?: ReactNode;
}) {
  return (
    <Card gap={10} border={on && !many ? tint : 'transparent'}>
      <Press
        accessibilityRole={many ? 'checkbox' : 'radio'}
        accessibilityState={{ checked: on }}
        accessibilityLabel={[label, detail, note].filter(Boolean).join(', ')}
        onPress={onPress}
        // The whole card, not only the line of words in it.
        hitSlop={14}
        style={{ flexDirection: 'row', alignItems: 'center', gap: 10 }}
      >
        {many ? (
          <View
            style={[
              styles.check,
              on ? { backgroundColor: tint } : { borderWidth: 2, borderColor: colors.line },
            ]}
          >
            {on && <Check size={14} color={colors.charcoal} strokeWidth={3} />}
          </View>
        ) : (
          <View style={[styles.radio, on && { borderWidth: 7, borderColor: tint }]} />
        )}
        <View style={{ flex: 1 }}>
          <Text v="strong" style={note ? null : { fontFamily: font.semibold }}>
            {label}
          </Text>
          {note && <Text v="small">{note}</Text>}
        </View>
        {detail && <Text v="strong">{detail}</Text>}
      </Press>
      {children}
    </Card>
  );
}

export function Chip({
  label,
  on = false,
  onPress,
  accent = 'dark',
}: {
  label: string;
  on?: boolean;
  onPress: () => void;
  accent?: 'dark' | 'orange' | 'green';
}) {
  const fill = { dark: colors.charcoal, orange: colors.orange, green: colors.greenFill }[accent];
  return (
    <Press
      accessibilityRole="button"
      accessibilityState={{ selected: on }}
      onPress={onPress}
      hitSlop={3}
      style={[styles.chip, on && { backgroundColor: fill, borderColor: fill }]}
    >
      <RNText
        maxFontSizeMultiplier={1.4}
        style={{
          fontFamily: font.semibold,
          fontSize: 13,
          color: on && accent !== 'orange' ? colors.white : colors.charcoal,
        }}
      >
        {label}
      </RNText>
    </Press>
  );
}
export const Chips = ({ children }: { children: ReactNode }) => (
  <View style={{ flexDirection: 'row', flexWrap: 'wrap', gap: 8 }}>{children}</View>
);

const tones = {
  green: [colors.greenTint, colors.greenDark],
  orange: [colors.orangeTint, colors.orangeText],
  yellow: [colors.yellowTint, colors.yellowText],
  red: [colors.redTint, colors.redDark],
  sand: [colors.sand, colors.charcoal],
  dark: [colors.charcoal, colors.white],
  navy: [colors.navyTint, colors.navy],
} as const;
export type Tone = keyof typeof tones;
export function Badge({ label, tone }: { label: string; tone: keyof typeof tones }) {
  const [backgroundColor, color] = tones[tone];
  return (
    <View style={[styles.badge, { backgroundColor }]}>
      <RNText maxFontSizeMultiplier={1.4} style={{ fontFamily: font.bold, fontSize: 12, color }}>
        {label}
      </RNText>
    </View>
  );
}

export function Segments<T extends string>({
  options,
  value,
  onChange,
}: {
  options: { key: T; label: string; count?: number }[];
  value: T;
  onChange: (key: T) => void;
}) {
  const look = chosen[APP] ?? chosen.customer;
  return (
    <View style={styles.segments} accessibilityRole="tablist">
      {options.map(({ key, label, count = 0 }) => {
        const on = key === value;
        return (
          <Press
            key={key}
            accessibilityRole="tab"
            accessibilityState={{ selected: on }}
            accessibilityLabel={count ? `${label}, ${count}` : label}
            onPress={() => onChange(key)}
            style={[styles.segment, on && { backgroundColor: look.fill }]}
          >
            <RNText
              numberOfLines={1}
              maxFontSizeMultiplier={options.length > 2 ? 1.1 : 1.4}
              style={{
                flexShrink: 1,
                fontFamily: on ? font.bold : font.semibold,
                fontSize: options.length > 3 ? 13 : 14,
                color: on ? look.ink : colors.muted,
              }}
            >
              {label}
            </RNText>
            {count > 0 && (
              <View style={[styles.many, { backgroundColor: on ? colors.white : colors.sand }]}>
                <RNText
                  allowFontScaling={false}
                  style={{ fontFamily: font.bold, fontSize: 11, lineHeight: 18, color: colors.charcoal }}
                >
                  {count > 99 ? '99+' : count}
                </RNText>
              </View>
            )}
          </Press>
        );
      })}
    </View>
  );
}

export function Field({
  label,
  error,
  note,
  style,
  ...props
}: TextInputProps & { label: string; error?: string; note?: string }) {
  return (
    <View style={{ gap: 6 }}>
      <Text v="label">{label}</Text>
      <TextInput
        accessibilityLabel={label}
        placeholderTextColor={colors.muted}
        maxFontSizeMultiplier={1.4}
        style={[styles.input, error ? { borderColor: colors.red } : null, style]}
        {...props}
      />
      {error ? (
        <ErrorText>{error}</ErrorText>
      ) : (
        note && (
          <Text v="tiny" style={{ marginTop: 2 }}>
            {note}
          </Text>
        )
      )}
    </View>
  );
}
export const ErrorText = ({ children }: { children: ReactNode }) => (
  <Text v="small" color={colors.redDark} accessibilityRole="alert" accessibilityLiveRegion="polite">
    {children}
  </Text>
);

export function Stepper({
  qty,
  onChange,
  small = false,
  min = 0,
  type,
}: {
  qty: number;
  /** Lets a large number be typed. What the box is called. */
  type?: string;
  onChange: (qty: number) => void;
  small?: boolean;
  min?: number;
}) {
  const side = small ? 34 : 44;
  const box: ViewStyle = {
    width: side,
    height: side,
    borderRadius: small ? 10 : 14,
    alignItems: 'center',
    justifyContent: 'center',
  };
  const hitSlop = small ? 5 : 0;
  const icon = small ? 14 : 18;
  return (
    <Row gap={small ? 10 : 14}>
      <Pressable
        accessibilityRole="button"
        accessibilityLabel={t('product.less')}
        disabled={qty <= min}
        hitSlop={hitSlop}
        onPress={() => onChange(qty - 1)}
        style={[box, styles.stepperLess, qty <= min && styles.pressed]}
      >
        <Minus size={icon} color={colors.charcoal} />
      </Pressable>
      {type ? (
        <Typed qty={qty} min={min} label={type} onChange={onChange} />
      ) : (
        <Text v={small ? 'strong' : 'title'} accessibilityLiveRegion="polite">
          {qty}
        </Text>
      )}
      <Press
        accessibilityRole="button"
        accessibilityLabel={t('product.more')}
        hitSlop={hitSlop}
        onPress={() => onChange(qty + 1)}
        style={[box, { backgroundColor: small ? colors.orange : colors.charcoal }]}
      >
        <Plus size={icon} color={small ? colors.charcoal : colors.white} />
      </Press>
    </Row>
  );
}

const MOST = 100_000;
function Typed({
  qty,
  min,
  label,
  onChange,
}: {
  qty: number;
  min: number;
  label: string;
  onChange: (qty: number) => void;
}) {
  // Empty while somebody is between two numbers. It counts as the smallest until they type the next.
  const [empty, setEmpty] = useState(false);
  return (
    <TextInput
      accessibilityLabel={label}
      keyboardType="number-pad"
      selectTextOnFocus
      maxLength={6}
      maxFontSizeMultiplier={1.3}
      value={empty ? '' : String(qty)}
      onBlur={() => setEmpty(false)}
      onChangeText={(text) => {
        const digits = text.replace(/\D/g, '');
        setEmpty(!digits);
        onChange(Math.min(MOST, Math.max(min, Number(digits))));
      }}
      style={[styles.input, { width: 92, minHeight: 44, textAlign: 'center', fontFamily: font.bold }]}
    />
  );
}

export function MenuRow({
  icon: Icon,
  label,
  note,
  onPress,
  toggle,
  danger = false,
  last = false,
}: {
  /** A switch at the right instead of the arrow. */
  toggle?: { on: boolean; onChange: (on: boolean) => void };
  icon: LucideIcon;
  label: string;
  note?: string;
  /** Left out for a row that only shows something. */
  onPress?: () => void;
  danger?: boolean;
  last?: boolean;
}) {
  const box = [styles.menuRow, !last && { borderBottomWidth: 1, borderColor: colors.line }];
  const words = (
    <>
      <View style={styles.menuIcon}>
        <Icon size={18} color={danger ? colors.redDark : colors.charcoal} />
      </View>
      <View style={{ flex: 1 }}>
        <Text v="strong" color={danger ? colors.redDark : undefined} style={{ fontFamily: font.semibold }}>
          {label}
        </Text>
        {note && (
          <Text v="tiny" style={{ marginTop: 2 }}>
            {note}
          </Text>
        )}
      </View>
    </>
  );
  if (toggle)
    return (
      <Flip {...toggle} label={[label, note].filter(Boolean).join(', ')} style={box}>
        {words}
      </Flip>
    );
  if (!onPress) return <View style={box}>{words}</View>;
  return (
    <Pressable
      accessibilityRole="button"
      onPress={onPress}
      style={({ pressed }) => [box, pressed && { backgroundColor: colors.sand }]}
    >
      {words}
      <ChevronRight size={18} color={colors.charcoal} />
    </Pressable>
  );
}
export const Menu = ({ title, children }: { title: string; children: ReactNode }) => (
  <View>
    <RNText style={styles.menuTitle} accessibilityRole="header">
      {title}
    </RNText>
    <View style={{ borderRadius: 18, overflow: 'hidden', backgroundColor: colors.white }}>{children}</View>
  </View>
);

export const Picture = ({
  size,
  round = 12,
  contain = false,
  style,
  ...props
}: ImageProps & { size: number; round?: number; contain?: boolean }) => (
  <Image
    contentFit={contain ? 'contain' : 'cover'}
    accessible={false}
    style={[{ width: size, height: size, borderRadius: round, backgroundColor: colors.sand }, style]}
    {...props}
  />
);

export const Bar = ({ fraction }: { fraction: number }) => (
  <View style={{ height: 8, borderRadius: 4, backgroundColor: colors.line, overflow: 'hidden' }}>
    <View
      style={{
        height: 8,
        borderRadius: 4,
        width: `${Math.round(Math.min(1, Math.max(0, fraction)) * 100)}%`,
        backgroundColor: colors.green,
      }}
    />
  </View>
);

export const Toggle = ({
  on,
  label,
  onChange,
  disabled,
}: {
  on: boolean;
  label: string;
  onChange: (on: boolean) => void;
  disabled?: boolean;
}) => (
  <Switch
    accessibilityLabel={label}
    value={on}
    onValueChange={onChange}
    disabled={disabled}
    trackColor={{ true: colors.green, false: '#9CA3AF' }}
    thumbColor={colors.white}
    ios_backgroundColor="#9CA3AF"
    {...(Platform.OS === 'web' && { activeThumbColor: colors.white })}
  />
);

/** A row of words with a switch at its end. The whole row switches it, not only the small part that moves. */
export const Flip = ({
  on,
  label,
  onChange,
  style,
  children,
}: {
  on: boolean;
  label: string;
  onChange: (on: boolean) => void;
  style?: StyleProp<ViewStyle>;
  children: ReactNode;
}) => (
  <Press
    accessibilityRole="switch"
    accessibilityLabel={label}
    accessibilityState={{ checked: on }}
    aria-checked={on}
    onPress={() => onChange(!on)}
    style={[{ flexDirection: 'row', alignItems: 'center', gap: 12 }, style]}
  >
    {children}
    <View
      style={{ pointerEvents: 'none' }}
      aria-hidden
      accessibilityElementsHidden
      importantForAccessibility="no-hide-descendants"
    >
      <Toggle on={on} label={label} onChange={onChange} />
    </View>
  </Press>
);

/** A label and an amount on one line. */
export const Line = ({
  label,
  value,
  total = false,
  tone,
}: {
  label: string;
  value: string;
  total?: boolean;
  tone?: string;
}) => (
  <Row>
    <Text color={total ? colors.charcoal : undefined} style={{ flex: 1 }}>
      {label}
    </Text>
    <Text color={tone ?? colors.charcoal} style={{ fontFamily: total ? font.bold : font.semibold }}>
      {value}
    </Text>
  </Row>
);

/** One figure under a coloured icon, and the way to what it counts. Four fit across a phone. */
export const Tile = ({
  icon: Icon,
  color,
  value,
  label,
  onPress,
}: {
  icon: LucideIcon;
  color: string;
  value: string;
  label: string;
  onPress: () => void;
}) => (
  <Press
    onPress={onPress}
    accessibilityLabel={`${label}, ${value}`}
    style={{
      flex: 1,
      alignItems: 'center',
      gap: 3,
      paddingVertical: 12,
      paddingHorizontal: 1,
      borderRadius: 16,
      backgroundColor: colors.white,
    }}
  >
    <Icon size={24} color={color} />
    <Text v="title" numberOfLines={1} adjustsFontSizeToFit maxFontSizeMultiplier={1.3}>
      {value}
    </Text>
    <Text
      v="tiny"
      center
      numberOfLines={2}
      maxFontSizeMultiplier={1.2}
      style={{ fontSize: 12, lineHeight: 15 }}
    >
      {label}
    </Text>
  </Press>
);

/** The name of a part of a page, how many it holds, and the way to the rest. */
export const Heading = ({
  title,
  count = 0,
  onAll,
}: {
  title: string;
  count?: number;
  onAll?: () => void;
}) => (
  <Row gap={8}>
    <Text v="h3">{title}</Text>
    {count > 0 && (
      <View style={{ minWidth: 22, borderRadius: 11, paddingHorizontal: 6, backgroundColor: colors.red }}>
        <Text v="label" center color={colors.white} maxFontSizeMultiplier={1.2} style={{ lineHeight: 22 }}>
          {count}
        </Text>
      </View>
    )}
    <View style={{ flex: 1 }} />
    {onAll && (
      <Press
        accessibilityRole="button"
        accessibilityLabel={`${t('common.seeAll')}, ${title}`}
        hitSlop={14}
        onPress={onAll}
        style={{ flexDirection: 'row', alignItems: 'center', gap: 4 }}
      >
        <Text v="label" color={colors.muted}>
          {t('common.seeAll')}
        </Text>
        <ArrowRight size={16} color={colors.muted} />
      </Press>
    )}
  </Row>
);
/** On or off, in words as well as the dot's colour. */
export const State = ({ on, label }: { on: boolean; label: string }) => (
  <Row gap={6}>
    <View
      style={{ width: 9, height: 9, borderRadius: 5, backgroundColor: on ? colors.green : colors.muted }}
    />
    <Text v="small" color={colors.charcoal}>
      {label}
    </Text>
  </Row>
);

/** A figure to read. Flat, because it opens nothing. */
export const Stat = ({ label, value }: { label: string; value: string }) => (
  <Card gap={4} pad={12} tint={colors.sand} style={{ flex: 1 }}>
    <Text v="tiny">{label}</Text>
    <Text v="title" numberOfLines={1} adjustsFontSizeToFit>
      {value}
    </Text>
  </Card>
);

export const Steps = ({ of, at, color }: { of: number; at: number; color: string }) => (
  <Row gap={6} style={{ paddingVertical: 2 }}>
    {Array.from({ length: of }, (_, i) => (
      <View
        key={i}
        style={{ flex: 1, height: 5, borderRadius: 3, backgroundColor: i < at ? color : colors.line }}
      />
    ))}
  </Row>
);

/** Tinted advice, with or without an icon. */
export const Tip = ({
  icon: Icon,
  tint = colors.greenTint,
  children,
}: {
  icon?: LucideIcon;
  tint?: string;
  children: ReactNode;
}) => (
  <Card tint={tint} pad={12}>
    <Row gap={10} style={{ alignItems: 'flex-start' }}>
      {Icon && <Icon size={18} color={colors.charcoal} style={{ marginTop: 1 }} />}
      <Text v="small" color={colors.charcoal} style={{ flex: 1 }}>
        {children}
      </Text>
    </Row>
  </Card>
);

/** A panel from the bottom of the screen. */
export function Sheet({
  open,
  onClose,
  title,
  children,
}: {
  open: boolean;
  onClose: () => void;
  title: string;
  children: ReactNode;
}) {
  const insets = useSafeAreaInsets();
  return (
    <Modal visible={open} transparent animationType="fade" onRequestClose={onClose}>
      {/* The panel stands on the keyboard. Placed by hand at the bottom, it would be behind it. */}
      <KeyboardAvoidingView behavior="padding" style={{ flex: 1, justifyContent: 'flex-end' }}>
        <Pressable
          accessibilityLabel={t('common.close')}
          style={[StyleSheet.absoluteFill, { backgroundColor: 'rgba(32,33,36,0.5)' }]}
          onPress={onClose}
        />
        <ScrollView
          style={styles.sheet}
          contentContainerStyle={{ padding: 20, paddingBottom: 20 + insets.bottom, gap: 14 }}
          // Otherwise the first press after typing only closes the keyboard, and the button seems dead.
          keyboardShouldPersistTaps="handled"
        >
          <Row style={{ alignItems: 'flex-start' }}>
            <Text v="h2" style={{ flex: 1, paddingTop: 8 }}>
              {title}
            </Text>
            <IconButton icon={X} label={t('common.close')} onPress={onClose} />
          </Row>
          {children}
        </ScrollView>
      </KeyboardAvoidingView>
    </Modal>
  );
}

export function Confirm({
  open,
  title,
  body,
  yes,
  no = t('common.cancel'),
  danger = true,
  busy,
  onYes,
  onClose,
}: {
  open: boolean;
  title: string;
  body: string;
  yes: string;
  no?: string;
  danger?: boolean;
  busy?: boolean;
  onYes: () => void;
  onClose: () => void;
}) {
  return (
    <Sheet open={open} onClose={onClose} title={title}>
      <Text>{body}</Text>
      <Button label={yes} kind={danger ? 'red' : 'orange'} onPress={onYes} busy={busy} />
      <Button label={no} kind="outline" onPress={onClose} />
    </Sheet>
  );
}

export const styles = StyleSheet.create({
  pressed: { opacity: 0.55 },
  iconButton: {
    width: sizes.touch,
    height: sizes.touch,
    borderRadius: 14,
    backgroundColor: colors.white,
    alignItems: 'center',
    justifyContent: 'center',
    borderBottomWidth: 1,
    borderColor: colors.line,
  },
  button: {
    borderRadius: radius.controlLarge,
    paddingHorizontal: 18,
    paddingVertical: 8,
    flexDirection: 'row',
    alignItems: 'center',
    justifyContent: 'center',
    gap: 8,
  },
  check: { width: 22, height: 22, borderRadius: 6, alignItems: 'center', justifyContent: 'center' },
  radio: { width: 22, height: 22, borderRadius: 11, borderWidth: 2, borderColor: colors.line },
  chip: {
    minHeight: 38,
    paddingHorizontal: 14,
    borderRadius: radius.pill,
    borderWidth: 1.5,
    borderColor: colors.line,
    backgroundColor: colors.white,
    justifyContent: 'center',
  },
  badge: {
    minHeight: 24,
    paddingHorizontal: 10,
    borderRadius: radius.pill,
    justifyContent: 'center',
  },
  segments: {
    flexDirection: 'row',
    gap: 2,
    padding: 4,
    borderRadius: 16,
    borderWidth: 1,
    borderColor: colors.line,
    backgroundColor: colors.white,
  },
  segment: {
    // As wide as its words need, so that a long one doesn't lose its end to a short neighbour.
    flexGrow: 1,
    flexShrink: 1,
    flexDirection: 'row',
    gap: 5,
    minHeight: sizes.touch,
    paddingHorizontal: 7,
    borderRadius: 12,
    alignItems: 'center',
    justifyContent: 'center',
  },
  many: { minWidth: 18, height: 18, borderRadius: 9, paddingHorizontal: 4, alignItems: 'center' },
  float: {
    position: 'absolute',
    right: 16,
    bottom: 14,
    borderRadius: radius.controlLarge,
    boxShadow: '0px 4px 12px rgba(32, 33, 36, 0.22)',
  },
  touched: { opacity: 0.6 },
  input: {
    minHeight: 52,
    borderWidth: 1.5,
    borderColor: colors.line,
    borderRadius: radius.control,
    paddingHorizontal: 14,
    fontFamily: font.medium,
    fontSize: 16,
    color: colors.charcoal,
    backgroundColor: colors.white,
  },
  stepperLess: { borderWidth: 1.5, borderColor: colors.line, backgroundColor: colors.white },
  menuRow: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: 12,
    minHeight: 60,
    paddingVertical: 10,
    paddingHorizontal: 14,
  },
  menuIcon: {
    width: 36,
    height: 36,
    borderRadius: 10,
    backgroundColor: colors.sand,
    alignItems: 'center',
    justifyContent: 'center',
  },
  menuTitle: {
    fontFamily: font.bold,
    fontSize: 12,
    color: colors.muted,
    textTransform: 'uppercase',
    letterSpacing: 0.5,
    paddingHorizontal: 4,
    paddingBottom: 6,
  },
  sheet: {
    flexGrow: 0,
    flexShrink: 1,
    maxHeight: '85%',
    backgroundColor: colors.cream,
    borderTopLeftRadius: 24,
    borderTopRightRadius: 24,
  },
});
