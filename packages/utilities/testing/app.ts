import { existsSync, readdirSync, readFileSync } from 'node:fs';
import { join } from 'node:path';
import type { ExpoConfig } from 'expo/config';
import { describe, expect, it } from 'vitest';
import { forThisBuild } from '../expo/index.cjs';

const packages = join(import.meta.dirname, '../..');
const files = (folder: string) =>
  readdirSync(folder, { recursive: true, encoding: 'utf8' })
    .filter((f) => /\.tsx?$/.test(f))
    .map((f) => [f, readFileSync(join(folder, f), 'utf8')] as const);

/** What must hold for each phone app by itself: its pages, its settings, and what it leaves to the other two. */
export function checkApp(
  folder: string,
  app: 'customer' | 'business' | 'rider',
  expected: { has: string[]; hasNot: string[]; plugins: string[]; notPlugins: string[] },
) {
  const { expo } = JSON.parse(readFileSync(join(folder, 'app.json'), 'utf8')) as { expo: ExpoConfig };
  const own = files(join(folder, 'src'));
  const pages = files(join(folder, 'src/app'))
    .map(([f]) => `/${f.replace(/\.tsx$/, '').replace(/\([^)]+\)\//g, '')}`)
    .map((p) => p.replace(/\/index$/, '') || '/')
    .filter((p) => !p.endsWith('_layout') && !p.startsWith('/+'));

  describe(`KIOSK ${app}`, () => {
    it('has its own pages, and none of the other apps’', () => {
      expect(pages).toEqual(expect.arrayContaining(expected.has));
      for (const page of expected.hasNot) expect(pages).not.toContain(page);
    });

    it('only opens pages that exist', () => {
      const shared = files(join(packages, 'authentication/src')).filter(
        ([f]) => app !== 'customer' || !/work|status|registration|details|notices/.test(f),
      );
      const opens = pages.map((p) => new RegExp(`^${p.replace(/\[\w+\]/g, '[^/]+')}$`));
      const dead: string[] = [];
      for (const [file, code] of [...own, ...shared])
        for (const [, , path] of code.matchAll(/(['"`])(\/(?!v1\/)[a-z][^'"`\s]*)\1/g)) {
          const page = path!.replace(/\$\{[^}]*\}/g, 'x').split('?')[0]!;
          if (!opens.some((o) => o.test(page) || o.test(page.replace(/\[\w+\]/g, 'x'))))
            dead.push(`${path} in ${file}`);
        }
      // The shared account page offers messages only in the business and rider apps.
      const known = app === 'customer' ? /push-target|^\/notices in account/ : /push-target/;
      expect(dead.filter((d) => !known.test(d))).toEqual([]);
    });

    it('answers every press with something to see', () => {
      // `Press` dims under the finger. A bare Pressable shows nothing, and feels like a dead button.
      const silent = [...own, ...files(join(packages, 'authentication/src'))].flatMap(([file, code]) =>
        [...code.matchAll(/<Pressable\b[\s\S]*?<\/Pressable>/g)]
          .filter(([tag]) => !tag.includes('pressed'))
          .map(() => file),
      );
      expect(silent).toEqual([]);
      // A row of a menu without an arrow or a switch looks the same as one that opens something.
      const idle = [...own, ...files(join(packages, 'authentication/src'))].flatMap(([file, code]) =>
        [...code.matchAll(/<MenuRow\b[\s\S]*?\n\s*\/>/g)]
          .filter(([tag]) => !/onPress=|toggle=|\{\.\.\.item\}/.test(tag))
          .map(() => file),
      );
      expect(idle).toEqual([]);
    });

    it('asks the server only for what its own person may use', () => {
      const others = ['customer', 'business', 'rider'].filter((r) => r !== app);
      for (const [file, code] of own)
        for (const other of others) expect(code, file).not.toMatch(new RegExp(`/v1/${other}[/'\`?]`));
    });

    it('has its own name and id, one for each kind of build', () => {
      const build = (env: Record<string, string>) => forThisBuild(expo, env as unknown as NodeJS.ProcessEnv);
      const live = {
        EXPO_PUBLIC_API_URL: 'https://api.example.test',
        EXPO_PUBLIC_SITE_URL: 'https://example.test',
        EXPO_PUBLIC_SUPPORT_PHONE: '0712 345 678',
        EAS_PROJECT_ID: 'id',
      };
      for (const [kind, end] of [
        ['development', '.dev'],
        ['staging', '.staging'],
        ['production', ''],
      ] as const) {
        const made = build({ ...live, EXPO_PUBLIC_KIOSK_ENV: kind });
        expect(made.ios?.bundleIdentifier).toBe(`ke.kiosk.${app}${end}`);
        expect(made.android?.package).toBe(`ke.kiosk.${app}${end}`);
        expect(made.extra).toMatchObject({ app, eas: { projectId: 'id' } });
      }
      expect(expo).toMatchObject({ slug: `kiosk-${app}`, scheme: `kiosk-${app}` });
      expect(Object.keys(JSON.parse(readFileSync(join(folder, 'eas.json'), 'utf8')).build)).toEqual(
        expect.arrayContaining(['development', 'staging', 'production']),
      );
    });

    it('asks the phone only for what it uses', () => {
      const plugins = (expo.plugins ?? []).map((p) => (Array.isArray(p) ? p[0] : p));
      expect(plugins).toEqual(expect.arrayContaining(expected.plugins));
      for (const plugin of expected.notPlugins) expect(plugins).not.toContain(plugin);
      expect(expo.android?.blockedPermissions).toContain('android.permission.ACCESS_BACKGROUND_LOCATION');
    });

    it('has every picture and settings file it needs', () => {
      for (const f of [
        'assets/icons/icon.png',
        'assets/icons/adaptive-foreground.png',
        'assets/icons/adaptive-monochrome.png',
        'assets/icons/notification.png',
        'assets/splash/splash.png',
        'assets/branding/logo-light.svg',
        'assets/branding/logo-dark.svg',
        ...[1, 2, 3, 4, 5, 6].map((n) => `assets/onboarding/${n}.webp`),
        '.env.example',
        '.env.staging.example',
        '.env.production.example',
        'store/listing.md',
        'store.config.json',
      ])
        expect(existsSync(join(folder, f)), f).toBe(true);
    });
  });
}
