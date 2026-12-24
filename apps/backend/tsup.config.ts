import { defineConfig } from 'tsup';

export default defineConfig({
  // The scripts run in production too, where the development tools aren't installed.
  entry: {
    server: 'src/server.ts',
    setup: 'scripts/setup.ts',
    migrate: 'scripts/migrate.ts',
    reconcile: 'scripts/reconcile.ts',
    'db-role': 'scripts/db-role.ts',
    'check-env': 'scripts/check-env.ts',
    'check-mpesa': 'scripts/check-mpesa.ts',
    'create-admin': 'scripts/create-admin.ts',
  },
  format: 'esm',
  target: 'node22',
  clean: true,
  sourcemap: true,
  // KIOSK's own packages ship TypeScript source, so they are bundled in.
  noExternal: [/^@kiosk\//],
});
