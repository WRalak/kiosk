import { useRef, type ComponentRef } from 'react';
import { Pressable, TextInput, View } from 'react-native';
import { colors, font, Row, Text } from './index';
import { t } from './i18n';

/** Four boxes over one real text field, so the keyboard, paste and screen readers all work normally. */
export function PinBoxes({
  value,
  wrong,
  onChange,
}: {
  value: string;
  wrong: boolean;
  onChange: (pin: string) => void;
}) {
  const input = useRef<ComponentRef<typeof TextInput>>(null);
  return (
    <Pressable accessible={false} onPress={() => input.current?.focus()}>
      <Row gap={10}>
        {[0, 1, 2, 3].map((i) => (
          <View
            key={i}
            style={{
              flex: 1,
              height: 58,
              borderRadius: 12,
              borderWidth: 2,
              borderColor: wrong ? colors.red : value.length > i ? colors.charcoal : colors.line,
              alignItems: 'center',
              justifyContent: 'center',
            }}
          >
            <Text v="h2">{value[i] ?? ''}</Text>
          </View>
        ))}
      </Row>
      <TextInput
        ref={input}
        accessibilityLabel={t('hand.pin')}
        value={value}
        onChangeText={(v) => onChange(v.replace(/\D/g, '').slice(0, 4))}
        keyboardType="number-pad"
        maxLength={4}
        caretHidden
        style={{ position: 'absolute', inset: 0, opacity: 0.02, fontFamily: font.regular, fontSize: 16 }}
      />
    </Pressable>
  );
}
