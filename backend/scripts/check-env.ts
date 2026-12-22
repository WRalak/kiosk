/**
 * Says which settings are filled in and what is wrong with them. Prints names, never values. It doesn't contact
 * anything, so "filled in" is not "works".
 *
 *   npm run env:check                              on your computer, for all three programs
 *   docker compose … run --rm api node dist/check-env.js     on a server
 */
import { loadEnv, serviceStates } from '../src/env';

const MARK = { set: 'filled in ', part: 'INCOMPLETE', off: 'empty     ' };
for (const s of serviceStates(process.env))
  console.log(
    `  ${MARK[s.state]}  ${s.label}${
      s.state === 'set' ? '' : s.state === 'part' ? `: needs ${s.missing.join(', ')}` : `. ${s.without}`
    }`,
  );
console.log(
  `  ${process.env.ALERT_WEBHOOK_URL || process.env.ALERT_PHONES ? MARK.set : MARK.off}  Alerts when something breaks`,
);
console.log(`  ${process.env.HEARTBEAT_URL ? MARK.set : MARK.off}  Outside uptime check`);
try {
  const env = loadEnv(process.env);
  console.log(`\n  The API can start, as ${env.KIOSK_ENV}.`);
} catch (err) {
  console.log(`\n${(err as Error).message}`);
  process.exitCode = 1;
}
