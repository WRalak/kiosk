import { coordinates } from '@kiosk/validation';
import * as Location from 'expo-location';

/** Asks for the location once, after a tap. The answer says why there isn't one, and when Android says an app made it up. */
export async function whereAmI(): Promise<
  { at: { lng: number; lat: number }; mocked: boolean } | { problem: 'denied' | 'far' }
> {
  const { granted } = await Location.requestForegroundPermissionsAsync();
  if (!granted) return { problem: 'denied' };
  const { coords, mocked = false } = await Location.getCurrentPositionAsync({
    accuracy: Location.Accuracy.Balanced,
  });
  const here = coordinates.safeParse({ lng: coords.longitude, lat: coords.latitude });
  return here.success ? { at: here.data, mocked } : { problem: 'far' };
}
