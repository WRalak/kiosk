import { fileURLToPath } from 'node:url';
import { defineConfig, type ViteUserConfig } from 'vitest/config';

const here = (path: string) => fileURLToPath(new URL(path, import.meta.url));

/**
 * Tests for a phone app or a package it uses. They cover logic, not screens: the parts of the phone they touch
 * (its storage, keychain and network) are stood in for by the small files here.
 */
export const forPhone = (name: string, app: string, folder: string): ViteUserConfig =>
  defineConfig({
    define: { __DEV__: 'false' },
    resolve: {
      alias: {
        '@react-native-async-storage/async-storage': here('./storage.ts'),
        'expo-constants': here('./constants.ts'),
        'expo-crypto': here('./native.ts'),
        'expo-network': here('./native.ts'),
        'expo-router': here('./native.ts'),
        'expo-secure-store': here('./native.ts'),
        'react-native': here('./native.ts'),
        '@/': `${folder}/src/`,
      },
    },
    test: { name, root: folder, include: ['test/**/*.test.ts'], env: { TEST_APP: app } },
  });
