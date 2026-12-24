const { readFileSync, writeFileSync } = require('node:fs');
const { join } = require('node:path');
const { withDangerousMod, withGradleProperties, withMainApplication } = require('expo/config-plugins');

/**
 * Without this the finished Android app closes the moment it opens. From version 9, Android's build tool drops the
 * empty constructor of a class that a library only asked to keep, and libraries behind notifications still
 * create such classes by name. The setting goes back to keeping it, for every library. The rule names the one
 * that crashed, in case the setting is ever withdrawn.
 */
const SETTING = { type: 'property', key: 'android.r8.strictFullModeForKeepRules', value: 'false' };
const RULE = '-keep class * extends androidx.room.RoomDatabase { <init>(); }';

const withSetting = (config) =>
  withGradleProperties(config, (c) => {
    c.modResults = [...c.modResults.filter((p) => p.key !== SETTING.key), SETTING];
    return c;
  });

const withRule = (config) =>
  withDangerousMod(config, [
    'android',
    (c) => {
      const file = join(c.modRequest.platformProjectRoot, 'app', 'proguard-rules.pro');
      const rules = readFileSync(file, 'utf8');
      if (!rules.includes(RULE)) writeFileSync(file, `${rules.trimEnd()}\n\n${RULE}\n`);
      return c;
    },
  ]);

/** Tells React Native when the phone started the app, so the time src/lib/health.ts reports includes all of it. */
const withStartTime = (config) =>
  withMainApplication(config, (c) => {
    const from = 'super.onCreate()\n';
    const line =
      '    com.facebook.react.bridge.ReactMarker.logMarker(com.facebook.react.bridge.ReactMarkerConstants.APP_STARTUP_START, android.os.Process.getStartUptimeMillis())\n';
    const code = c.modResults.contents;
    if (!code.includes(from))
      throw new Error('android-release: MainApplication has changed. Update this plugin.');
    if (!code.includes(line)) c.modResults.contents = code.replace(from, from + line);
    return c;
  });

module.exports = (config) => withStartTime(withRule(withSetting(config)));
