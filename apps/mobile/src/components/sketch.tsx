import { ESTATE_CENTRES } from '@kiosk/shared';
import { useState } from 'react';
import { View } from 'react-native';
import Svg, { Circle, G, Path, Text as SvgText } from 'react-native-svg';
import { colors } from './ui';

export interface Point {
  lng: number;
  lat: number;
}
export interface MapProps {
  pickup: Point;
  drop: Point;
  rider: Point | null;
  /** The rider has the order, so the line behind them is done. */
  collected: boolean;
  height: number;
}

/** The coast from Kilifi to Diani, roughly. East of it is sea. */
const COAST: [number, number][] = [
  [39.86, -3.63],
  [39.76, -3.93],
  [39.742, -3.98],
  [39.728, -4.02],
  [39.72, -4.045],
  [39.69, -4.068],
  [39.68, -4.085],
  [39.665, -4.105],
  [39.6, -4.28],
];
const SHOP = 'M3 9l1.2-5h15.6L21 9M4 9v11h16V9M9 20v-6h6v6';
const HOUSE = 'M3 11l9-8 9 8M5 10v10h14V10';
const BIKE =
  'M5 20a3 3 0 1 0 0-6 3 3 0 0 0 0 6zM19 20a3 3 0 1 0 0-6 3 3 0 0 0 0 6zM8 17h5l3-7h3M13 6h2l3 8M7 11h6';

/**
 * A drawn map: real positions and distances, straight lines instead of roads. Used where map tiles aren't
 * available, so the delivery can always be followed.
 */
export function SketchMap({ pickup, drop, rider, collected, height }: MapProps) {
  const [width, setWidth] = useState(0);
  const points = [pickup, drop, ...(rider ? [rider] : [])];
  const lngs = points.map((p) => p.lng);
  const lats = points.map((p) => p.lat);
  const span = Math.max(
    Math.max(...lngs) - Math.min(...lngs),
    ((Math.max(...lats) - Math.min(...lats)) * width) / height || 0,
    0.012,
  );
  const scale = (width * 0.62) / span;
  const middle = {
    lng: (Math.max(...lngs) + Math.min(...lngs)) / 2,
    lat: (Math.max(...lats) + Math.min(...lats)) / 2,
  };
  const x = (lng: number) => width / 2 + (lng - middle.lng) * scale;
  const y = (lat: number) => height / 2 - (lat - middle.lat) * scale;
  const path = (list: [number, number][]) =>
    list.map(([lng, lat], i) => `${i ? 'L' : 'M'}${x(lng).toFixed(1)} ${y(lat).toFixed(1)}`).join(' ');
  const line = (...list: Point[]) => path(list.map((p) => [p.lng, p.lat]));
  const pin = (p: Point, fill: string, icon: string, ink: string, size = 13) => (
    <G>
      <Circle cx={x(p.lng)} cy={y(p.lat)} r={size} fill={fill} stroke={colors.white} strokeWidth={2} />
      <G transform={`translate(${x(p.lng) - 7} ${y(p.lat) - 7}) scale(0.58)`}>
        <Path
          d={icon}
          stroke={ink}
          strokeWidth={2.6}
          fill="none"
          strokeLinecap="round"
          strokeLinejoin="round"
        />
      </G>
    </G>
  );
  return (
    <View
      onLayout={(e) => setWidth(e.nativeEvent.layout.width)}
      style={{ height, backgroundColor: '#EDE7D9' }}
    >
      {width > 0 && (
        <Svg width={width} height={height}>
          {[0.18, 0.5, 0.82].map((at) => (
            <Path
              key={at}
              d={`M-10 ${height * at + 26} L${width + 10} ${height * at - 30}`}
              stroke={colors.white}
              strokeWidth={6}
            />
          ))}
          <Path
            d={`M${width * 0.28} -10 L${width * 0.55} ${height + 10}`}
            stroke={colors.white}
            strokeWidth={6}
          />
          <Path
            d={`${path(COAST)} L${width * 4 + 2000} ${height * 4} L${width * 4 + 2000} -4000 Z`}
            fill="#BFDDEC"
          />
          {Object.entries(ESTATE_CENTRES).map(([name, [lng, lat]]) => (
            <SvgText
              key={name}
              x={x(lng)}
              y={y(lat) - 20}
              fontSize={11}
              fill={colors.muted}
              textAnchor="middle"
            >
              {name}
            </SvgText>
          ))}
          <Path d={line(pickup, drop)} stroke="#8FCBA8" strokeWidth={5} strokeLinecap="round" />
          {rider && (
            <Path
              d={collected ? line(pickup, rider) : line(rider, pickup)}
              stroke={colors.green}
              strokeWidth={5}
              strokeLinecap="round"
              strokeDasharray={collected ? undefined : '2 9'}
            />
          )}
          {pin(pickup, colors.charcoal, SHOP, colors.yellow)}
          {pin(drop, colors.orange, HOUSE, colors.charcoal)}
          {rider && (
            <>
              <Circle cx={x(rider.lng)} cy={y(rider.lat)} r={20} fill={colors.green} opacity={0.22} />
              {pin(rider, colors.green, BIKE, colors.white, 14)}
            </>
          )}
        </Svg>
      )}
    </View>
  );
}
