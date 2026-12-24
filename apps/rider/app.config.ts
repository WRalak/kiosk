import { forThisBuild } from '@kiosk/utilities/expo';
import type { ConfigContext, ExpoConfig } from 'expo/config';

/** app.json holds what never changes. What depends on the build comes from its settings, checked first. */
export default ({ config }: ConfigContext): ExpoConfig => forThisBuild(config as ExpoConfig, process.env);
