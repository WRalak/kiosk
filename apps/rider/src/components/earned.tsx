import { Card, colors, Row, Text } from '@kiosk/ui';
import { Wallet } from '@kiosk/ui/icons';
import { formatMoney } from '@kiosk/utilities';
import { View } from 'react-native';

/** What the rider earned today, the largest thing on the page. */
export const EarnedCard = ({
  label,
  amount,
  note,
  dark,
  onPress,
}: {
  label: string;
  amount: number;
  note?: string;
  /** On the green top of the home page. */
  dark?: boolean;
  onPress?: () => void;
}) => (
  <Card tint={dark ? colors.greenDark : colors.greenFill} pad={18} onPress={onPress}>
    <Row>
      <View style={{ flex: 1, gap: 2 }}>
        <Text v="strong" color={colors.white}>
          {label}
        </Text>
        <Text v="display" color={colors.white}>
          {formatMoney(amount)}
        </Text>
        {note && (
          <Text v="small" bold color={colors.white}>
            {note}
          </Text>
        )}
      </View>
      <Wallet size={40} color={colors.white} />
    </Row>
  </Card>
);
