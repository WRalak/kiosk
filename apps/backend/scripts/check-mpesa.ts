/**
 * Tries the Daraja settings in .env, one step at a time. It never touches the database, so no order can be
 * marked paid from here.
 *
 *   npm run check:mpesa -- login                              the key and secret work
 *   npm run check:mpesa -- prompt --phone 07... --amount 1    sends a real prompt. In production this takes real money
 *   npm run check:mpesa -- ask --id ws_CO_...                 asks Safaricom what happened to a prompt
 */
import { normalisePhone } from '@kiosk/validation';
import { parseArgs } from 'node:util';
import { createInterface } from 'node:readline/promises';
import { loadEnv } from '../src/env';
import { createMpesa, Daraja } from '../src/services/mpesa';

const stop = (why: string): never => {
  console.error(why);
  process.exit(1);
};
const { values, positionals } = parseArgs({
  allowPositionals: true,
  options: { phone: { type: 'string' }, amount: { type: 'string' }, id: { type: 'string' } },
});
const env = loadEnv(process.env);
const mpesa = createMpesa(env);
if (!(mpesa instanceof Daraja))
  throw new Error('Fill in every DARAJA_ setting and MPESA_CALLBACK_SECRET first.');
const live = env.DARAJA_ENV === 'production';
console.log(live ? 'Safaricom LIVE: real money' : 'Safaricom sandbox: no real money');

/** Asks until Safaricom has an answer, for up to 90 seconds. */
async function follow(id: string) {
  for (let i = 0; i < 18; i++) {
    const answer = await mpesa!.query(id);
    if (answer.state === 'confirmed') return console.log('Safaricom confirms it was paid.');
    if (answer.state === 'failed') return console.log(`Not paid. Safaricom's code: ${answer.code}`);
    await new Promise((r) => setTimeout(r, 5000));
  }
  console.log('Safaricom still has no answer. Run "ask" again later.');
}

switch (positionals[0]) {
  case 'login':
    await mpesa.login();
    console.log('Signed in to Daraja.');
    break;
  case 'prompt': {
    const phone = normalisePhone(values.phone ?? '') ?? stop('Give a Kenyan number with --phone.');
    const amount = Number(values.amount ?? 1);
    if (!Number.isInteger(amount) || amount < 1 || amount > 10) stop('--amount must be 1 to 10.');
    if (live) {
      const ask = createInterface({ input: process.stdin, output: process.stdout });
      const yes = await ask.question(`Take KSh ${amount} of real money from ${phone}? Type YES: `);
      ask.close();
      if (yes !== 'YES') stop('Nothing was sent.');
    }
    const { checkoutRequestId } = await mpesa.push({ phone, amount, reference: 'TEST' });
    console.log(`Prompt sent. CheckoutRequestID: ${checkoutRequestId}`);
    await follow(checkoutRequestId);
    console.log(
      'The callback goes to the running API. With no order behind it, a paid prompt shows in the console under M-Pesa → Unmatched: send it back from there.',
    );
    break;
  }
  case 'ask':
    await follow(values.id ?? stop('Give the CheckoutRequestID with --id.'));
    break;
  default:
    stop('Say what to try: login, prompt or ask.');
}
