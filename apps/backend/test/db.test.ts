import { sql } from 'drizzle-orm';
import { describe, expect, inject, it } from 'vitest';
import { connectDb, isDuplicate, migrateDb, newId, rows, transaction } from '../src/db';
import { sweepExpired } from '../src/database/model';
import { Counter, Promotion, StockMove } from '../src/models/commerce';
import { Address } from '../src/models/commerce';
import { Account, OtpCode } from '../src/models/identity';
import { Business, Order } from '../src/models/marketplace';
import { createOrder } from './helpers';
import { Payout } from '../src/models/finance';

const at = (change: (url: URL) => void) => {
  const url = new URL(inject('databaseUrl'));
  change(url);
  return url.toString();
};

it('says what to do when it can’t connect, without the address or password', async () => {
  const cases: [string, string][] = [
    [at((u) => ((u.port = '1'), (u.password = 'hidden-word'))), 'npm run db:up'],
    [at((u) => ((u.hostname = 'no-such-host.invalid'), (u.password = 'hidden-word'))), 'can’t be found'],
    [at((u) => (u.pathname = '/not-there')), 'no database with the name'],
    [at((u) => (u.username = 'stranger')), 'refused the user name or password'],
    [at((u) => (u.pathname = '/postgres')), 'npm run migrate'],
  ];
  const [{ here }] = (await rows(sql`select current_database() as here`)) as [{ here: string }];
  for (const [url, text] of cases) {
    const err = await connectDb(url).then(
      () => undefined,
      (e: Error) => e,
    );
    expect(err?.message).toContain(text);
    expect(err?.message).not.toContain('hidden-word');
  }
  await connectDb(at((u) => (u.pathname = here!)));
});

it('can be brought up to date twice, or by two servers at once', async () => {
  await Promise.all([migrateDb(inject('databaseUrl')), migrateDb(inject('databaseUrl'))]);
});

describe('the database itself', () => {
  const person = () => Account.create({ phone: `+2547${Math.floor(1e7 + Math.random() * 8e7)}`, name: 'A' });
  const no = (work: Promise<unknown>, text: RegExp) => expect(work).rejects.toThrow(text);

  it('refuses a record that points at nothing', () =>
    no(
      Address.create({
        accountId: newId(),
        label: 'Home',
        estate: 'Nyali',
        landmark: 'x',
        city: 'Mombasa',
        region: 'Mombasa',
      } as never),
      /foreign key|null value/,
    ));

  it('refuses money that is negative, and an offer that spends more than its budget', async () => {
    const { id } = await person();
    await no(rows(sql`update accounts set credit = -1 where id = ${id}`), /check constraint/);
    const offer = await Promotion.create({
      name: 'Offer',
      type: 'fixed',
      value: 50,
      budget: 100,
      startsAt: new Date(),
      endsAt: new Date(Date.now() + 86_400_000),
    } as never);
    await no(rows(sql`update promotions set spent = 101 where id = ${offer.id}`), /check constraint/);
  });

  it('refuses an order that doesn’t add up, whatever the code worked out', async () => {
    const customer = await person();
    const shop = await Business.create({
      name: 'Shop',
      category: 'kiosks',
      estate: 'Nyali',
      landmark: 'x',
      opensAt: '08:00',
      closesAt: '20:00',
      till: '5123456',
      kraPin: 'A123456789B',
      deliveryModes: ['kiosk_rider'],
    });
    const order = await createOrder(shop.id, customer.id);
    await no(Order.updateOne({ id: order.id }, { $set: { total: 1 } }), /can't be changed/);
    await no(createOrder(shop.id, customer.id, { total: 1 }), /adds_up/);
    await no(createOrder(newId(), customer.id), /foreign key/);
  });

  it('refuses a payout that doesn’t add up', () =>
    no(
      Payout.create({
        payeeType: 'business',
        payeeId: newId(),
        periodTo: new Date(),
        gross: 100,
        deductions: 10,
        net: 95,
        channel: 'till',
        destination: '5123456',
        preparedBy: 'me',
      } as never),
      /check constraint/,
    ));

  it('refuses changes to history, even from the console', async () => {
    const [history] = await rows<{ n: number }>(
      sql`select count(*) as n from pg_trigger where tgname like '%\\_final'`,
    );
    expect(history!.n).toBe(20);
    expect(await StockMove.count()).toBe(0);
  });

  it('runs changes that meet each other one after the other, and loses none', async () => {
    await Counter.create({ id: 'meet', value: 0 });
    await Promise.all(
      Array.from({ length: 20 }, () =>
        transaction(async (session) => {
          const { value } = await Counter.findById('meet').session(session).orFail();
          await Counter.updateOne({ id: 'meet' }, { $set: { value: value + 1 } }, { session });
        }),
      ),
    );
    expect((await Counter.findById('meet').orFail()).value).toBe(20);
  });

  it('keeps nothing of a change that failed half way', async () => {
    await no(
      transaction(async (session) => {
        await Counter.create({ id: 'half', value: 1 }, { session });
        throw new Error('stopped');
      }),
      /stopped/,
    );
    expect(await Counter.exists({ id: 'half' })).toBe(false);
    await Counter.create({ id: 'half', value: 1 });
    await expect(Counter.create({ id: 'half', value: 1 }).catch(isDuplicate)).resolves.toBe(true);
  });

  it('never passes a mistyped field, or a value that is missing, off as “everyone”', async () => {
    await no(Account.find({ phne: '+254712345678' } as never).exec(), /phne/);
    await no(Account.find({ phone: undefined } as never).exec(), /phone/);
  });

  it('clears away codes whose time has passed', async () => {
    const code = (phone: string, ms: number) =>
      OtpCode.create({
        phone,
        codeHash: 'x',
        attempts: 0,
        lastSentAt: new Date(),
        expiresAt: new Date(Date.now() + ms),
      });
    await code('+254712345678', -1000);
    await code('+254712345679', 60_000);
    await sweepExpired(new Date());
    expect((await OtpCode.find()).map((c) => c.phone)).toEqual(['+254712345679']);
  });
});
