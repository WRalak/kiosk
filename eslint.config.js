import js from '@eslint/js';
import reactHooks from 'eslint-plugin-react-hooks';
import globals from 'globals';
import tseslint from 'typescript-eslint';

export default tseslint.config(
  {
    ignores: [
      '**/dist/**',
      '**/.next/**',
      '**/.expo/**',
      'apps/*/{android,ios}/**',
      'design/**',
      '**/next-env.d.ts',
      'coverage/**',
    ],
  },
  js.configs.recommended,
  ...tseslint.configs.recommended,
  {
    languageOptions: { globals: globals.node },
    rules: {
      '@typescript-eslint/no-unused-vars': ['error', { argsIgnorePattern: '^_', varsIgnorePattern: '^_' }],
      '@typescript-eslint/consistent-type-imports': 'error',
      'no-console': 'error',
    },
  },
  {
    files: [
      '{apps/{admin,business,customer,rider},packages/{api-client,authentication,ui,utilities}}/**/*.{ts,tsx}',
    ],
    ...reactHooks.configs.flat.recommended,
  },
  { files: ['**/*.cjs'], languageOptions: { sourceType: 'commonjs' } },
  {
    // Metro finds images and fonts through require().
    files: [
      'packages/ui/src/{art,brand}.ts',
      'apps/*/src/pictures.ts',
      'packages/design-tokens/src/fonts.ts',
      'packages/utilities/expo/*.cjs',
    ],
    rules: { '@typescript-eslint/no-require-imports': 'off' },
  },
  { files: ['**/scripts/**'], rules: { 'no-console': 'off' } },
);
