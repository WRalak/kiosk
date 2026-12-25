import type { ImageSource } from 'expo-image';

type Art = ImageSource | number;
export const avatars = {
  customer: require('../assets/avatar-customer.png') as Art,
  rider: require('../assets/avatar-rider.png') as Art,
};
