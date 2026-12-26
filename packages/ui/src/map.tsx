import Constants from 'expo-constants';
import { House, Motorbike, Store, type LucideIcon } from './icons';
import { useEffect, useRef } from 'react';
import { Platform, View } from 'react-native';
import MapView, { Marker, Polyline } from 'react-native-maps';
import { useSettings } from '@kiosk/api-client/settings';
import { SketchMap, SketchPlace, type MapProps, type PlaceProps, type Point } from './sketch';
import { colors } from '.';

/** Google Maps on Android closes the app when it has no key, so without one the drawn map is used. */
const TILES = Platform.OS === 'ios' || Constants.expoConfig?.extra?.googleMaps === true;
const at = ({ lng, lat }: Point) => ({ longitude: lng, latitude: lat });

const Pin = ({
  point,
  icon: Icon,
  fill,
  ink,
}: {
  point: Point;
  icon: LucideIcon;
  fill: string;
  ink: string;
}) => (
  <Marker coordinate={at(point)} anchor={{ x: 0.5, y: 0.5 }}>
    <View
      style={{
        width: 32,
        height: 32,
        borderRadius: 16,
        borderWidth: 2,
        borderColor: colors.white,
        backgroundColor: fill,
        alignItems: 'center',
        justifyContent: 'center',
      }}
    >
      <Icon size={16} color={ink} />
    </View>
  </Marker>
);

/** A map to move under a pin that stays in the middle. */
export function PlaceMap(props: PlaceProps) {
  const saver = useSettings((s) => s.saver);
  const map = useRef<MapView>(null);
  // Where the map itself said it is, so it isn't told to go where it already is.
  const said = useRef(props.at);
  useEffect(() => {
    if (said.current === props.at) return;
    said.current = props.at;
    map.current?.animateToRegion({ ...at(props.at), latitudeDelta: 0.008, longitudeDelta: 0.008 });
  }, [props.at]);
  if (!TILES || saver) return <SketchPlace {...props} />;
  return (
    <MapView
      ref={map}
      style={{ height: props.height }}
      initialRegion={{ ...at(props.at), latitudeDelta: 0.02, longitudeDelta: 0.02 }}
      rotateEnabled={false}
      pitchEnabled={false}
      toolbarEnabled={false}
      onRegionChangeComplete={(region, details) => {
        if (!details?.isGesture) return;
        said.current = { lng: region.longitude, lat: region.latitude };
        props.onMove(said.current);
      }}
    />
  );
}

export function RouteMap(props: MapProps) {
  const saver = useSettings((s) => s.saver);
  if (!TILES || saver) return <SketchMap {...props} />;
  const { pickup, drop, rider, collected, height } = props;
  const lngs = [pickup.lng, drop.lng, rider?.lng ?? pickup.lng];
  const lats = [pickup.lat, drop.lat, rider?.lat ?? pickup.lat];
  const middle = (list: number[]) => (Math.max(...list) + Math.min(...list)) / 2;
  const spread = (list: number[]) => Math.max(0.012, (Math.max(...list) - Math.min(...list)) * 1.6);
  return (
    <MapView
      style={{ height }}
      region={{
        latitude: middle(lats),
        longitude: middle(lngs),
        latitudeDelta: spread(lats),
        longitudeDelta: spread(lngs),
      }}
      scrollEnabled={false}
      zoomEnabled={false}
      rotateEnabled={false}
      pitchEnabled={false}
      toolbarEnabled={false}
    >
      <Polyline coordinates={[at(pickup), at(drop)]} strokeColor="#8FCBA8" strokeWidth={5} />
      {rider && (
        <Polyline
          coordinates={[at(rider), at(pickup)]}
          strokeColor={colors.green}
          strokeWidth={5}
          lineDashPattern={collected ? undefined : [4, 8]}
        />
      )}
      <Pin point={pickup} icon={Store} fill={colors.charcoal} ink={colors.yellow} />
      <Pin point={drop} icon={House} fill={colors.orange} ink={colors.charcoal} />
      {rider && <Pin point={rider} icon={Motorbike} fill={colors.green} ink={colors.white} />}
    </MapView>
  );
}
