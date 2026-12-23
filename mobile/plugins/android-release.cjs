const { readFileSync, writeFileSync } = require('node:fs');
const { join } = require('node:path');
const { withDangerousMod, withGradleProperties } = require('expo/config-plugins');

/**
 * Without this the finished Android app closes the moment it opens. From version 9, Android's build tool drops the
 * empty constructor of a class that a library only asked to keep, and libraries behind notifications still
 * create such classes by name. The setting goes back to keeping it, for every library. The rule names the one
 * that crashed, in case the setting is ever withdrawn.
 */
const SETTING = { type: 'property', key: 'android.r8.strictFullModeForKeepRules', value: 'false' };
const RULE = '-keep class * extends androidx.room.RoomDatabase { <init>(); }';

module.exports = (config) =>
  withDangerousMod(
    withGradleProperties(config, (c) => {
      c.modResults = [...c.modResults.filter((p) => p.key !== SETTING.key), SETTING];
      return c;
    }),
    [
      'android',
      (c) => {
        const file = join(c.modRequest.platformProjectRoot, 'app', 'proguard-rules.pro');
        const rules = readFileSync(file, 'utf8');
        if (!rules.includes(RULE)) writeFileSync(file, `${rules.trimEnd()}\n\n${RULE}\n`);
        return c;
      },
    ],
  );
