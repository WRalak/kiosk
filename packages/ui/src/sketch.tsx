import { COAST, ESTATE_CENTRES, here } from '@kiosk/shared-types';
import { useRef, useState } from 'react';
import { View, type GestureResponderEvent } from 'react-native';
import Svg, { Circle, G, Path, Text as SvgText } from 'react-native-svg';
import { colors, font } from '.';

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
          {/* The coast and the names are Mombasa's. Elsewhere the drawing is just the two ends and the road. */}
          {here().code === 'KE' && (
            <Path
              d={`${path(COAST)} L${width * 4 + 2000} ${height * 4} L${width * 4 + 2000} -4000 Z`}
              fill="#BFDDEC"
            />
          )}
          {here().code === 'KE' &&
            Object.entries(ESTATE_CENTRES).map(([name, [lng, lat]]) => (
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

export interface PlaceProps {
  /** The middle of the map. */
  at: Point;
  onMove: (to: Point) => void;
  names: readonly { estate: string; lng: number; lat: number }[];
  height: number;
  /** How close: units on the screen for each degree. The street map has its own. */
  scale: number;
}
/** A drawn map to move under a pin: the coast and the estates KIOSK serves, where they really are. */
export function SketchPlace({ at, onMove, names, height, scale }: PlaceProps) {
  const [width, setWidth] = useState(0);
  const [drag, setDrag] = useState({ x: 0, y: 0 });
  const from = useRef({ x: 0, y: 0 });
  const go = (dx: number, dy: number) => {
    setDrag({ x: 0, y: 0 });
    onMove({ lng: at.lng - dx / scale, lat: at.lat + dy / scale });
  };
  const moved = ({ nativeEvent: e }: GestureResponderEvent) => ({
    x: e.pageX - from.current.x,
    y: e.pageY - from.current.y,
  });
  const x = (lng: number) => width / 2 + (lng - at.lng) * scale + drag.x;
  const y = (lat: number) => height / 2 - (lat - at.lat) * scale + drag.y;
  return (
    <View
      onStartShouldSetResponder={() => true}
      onMoveShouldSetResponder={() => true}
      // The page behind it would scroll away under the finger.
      onResponderTerminationRequest={() => false}
      onResponderGrant={({ nativeEvent: e }) => {
        from.current = { x: e.pageX, y: e.pageY };
      }}
      onResponderMove={(e) => setDrag(moved(e))}
      onResponderRelease={(e) => {
        const by = moved(e);
        if (Math.hypot(by.x, by.y) > 6) return go(by.x, by.y);
        // A tap: that spot comes to the middle.
        go(width / 2 - e.nativeEvent.locationX, height / 2 - e.nativeEvent.locationY);
      }}
      onResponderTerminate={() => setDrag({ x: 0, y: 0 })}
      onLayout={(e) => setWidth(e.nativeEvent.layout.width)}
      style={{ height, backgroundColor: '#EDE7D9', overflow: 'hidden' }}
    >
      {width > 0 && (
        <Svg width={width} height={height} pointerEvents="none">
          {here().code === 'KE' && (
            <Path
              d={`${COAST.map(([lng, lat], i) => `${i ? 'L' : 'M'}${x(lng).toFixed(1)} ${y(lat).toFixed(1)}`).join(' ')} L${width + scale} ${height + scale} L${width + scale} ${-scale} Z`}
              fill="#BFDDEC"
            />
          )}
          {names.map((n) => (
            <G key={n.estate}>
              <Circle cx={x(n.lng)} cy={y(n.lat)} r={3.5} fill={colors.muted} />
              <SvgText
                x={x(n.lng)}
                y={y(n.lat) - 9}
                fontSize={12}
                fontFamily={font.medium}
                fill={colors.muted}
                textAnchor="middle"
              >
                {n.estate}
              </SvgText>
            </G>
          ))}
        </Svg>
      )}
    </View>
  );
}
