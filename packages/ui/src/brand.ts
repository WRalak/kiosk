import type { ImageSource } from 'expo-image';

type Art = ImageSource | number;
/** Drawn in assets/logo.svg. */
export const logo: Art = require('../assets/logo.png');
export const avatars = {
  customer: require('../assets/avatar-customer.png') as Art,
  rider: require('../assets/avatar-rider.png') as Art,
};
/** The illustration on the first page. */
export const roleArt = {
  customer: require('../assets/role-customer.png') as Art,
  business: require('../assets/role-business.png') as Art,
};
