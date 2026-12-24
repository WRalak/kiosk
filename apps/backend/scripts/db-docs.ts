/** Writes documentation/database/collections.md from the models. CI fails if it is out of date: npm run docs:db */
import { writeFileSync } from 'node:fs';
import { join } from 'node:path';
import mongoose, { type Schema, type SchemaType } from 'mongoose';
import '../src/app';
import { APPEND_ONLY } from '../src/models/types';

const FOR: Record<string, string> = {
  Account: 'A person, known by their phone number',
  Session: 'One signed-in app on one phone. Only hashes of its keys',
  OtpCode: 'The sign-in code waiting for a number',
  SignInEvent: 'What happened when people signed in, as keyed hashes, to spot abuse',
  RateLimit: 'How often something was tried in a period',
  AdminUser: 'KIOSK staff',
  AdminSession: 'A signed-in member of staff',
  AuditLog: 'Everything staff did, and what was refused',
  Business:
    'A shop: its own stock, staff, hours, Till and approval. A branch is a business with a `parentId`',
  Staff: 'Who works in a business, and as what',
  Rider: 'A rider: vehicle, status, last place and the cash they hold',
  Order: 'An order. Amounts and rates are fixed when it is placed',
  Product: 'Something a business sells, with how many there are',
  Address: 'Where someone wants things brought',
  Favourite: 'Shops someone has saved',
  Promotion: 'An offer, with or without a code. Without a business it is KIOSK’s',
  PromotionUse: 'Who used a code, as a keyed hash that outlives the account',
  StockMove: 'Every change to stock, and why',
  Zone: 'A neighbourhood KIOSK delivers to, with its edges on the map',
  Counter: 'Order numbers, finished migrations, scheduled runs and the subsidy budget used',
  GroupBasket: 'A basket several people fill',
  CounterSale: 'A sale in the shop, outside KIOSK. None of this money is KIOSK’s',
  Payment: 'Money asked for. Confirmed only after KIOSK asks the provider itself',
  Refund: 'Money to give back, who bears it and who decided',
  LedgerEntry: 'The books: each row moves one amount from a credit account to a debit account',
  Payout: 'Money on its way to a business, a rider or a customer',
  CommissionRule: 'A commission rate, from a date',
  ConfigVersion: 'Fees, pay, limits and languages, by version',
  Campaign: 'A paid placement. Off at launch',
  Subscription: 'The plan a business is on. Off at launch',
  CreditMove: 'Every change to KIOSK credit',
  PointLot: 'Points from one order, used oldest first',
  PointMove: 'Every change to points',
  Referral: 'Who invited whom',
  Job: 'One trip: a pickup and up to three deliveries',
  LocationPing: 'The way a rider went on one trip',
  Upload: 'A file someone was allowed to send',
  Ticket: 'A question, a dispute or an SOS',
  Fault: 'An unexpected error, with personal details taken out',
  Incident: 'A problem that needs a person. Opens and closes itself',
  AppDay: 'How apps started each day, by version. Counts only',
  CountryState: 'Which countries are open, and who signed each check',
  RoleGrant: 'Which apps a person may use, and who approved it',
  ProductReport: 'A customer says a listing is wrong',
  AdEvent: 'Who saw or tapped an advert, as a keyed hash. Off at launch',
};

const typeOf = (t: SchemaType): string => {
  const inner = (t as { embeddedSchemaType?: SchemaType }).embeddedSchemaType;
  if (t.instance === 'Array') return `${inner ? typeOf(inner) : 'mixed'}[]`;
  return t.instance === 'Embedded' ? 'object' : t.instance.toLowerCase();
};
const cell = (s: string) => s.replaceAll('|', '\\|').replaceAll('\n', ' ');

function fields(schema: Schema, before = ''): string[] {
  return Object.entries(schema.paths).flatMap(([path, t]) => {
    if (path === '_id' && before) return [];
    const o = t.options as { ref?: unknown; enum?: unknown[]; min?: unknown };
    const values = (t as { enumValues?: unknown[] }).enumValues ?? [];
    const inner = (t as { embeddedSchemaType?: { options?: { ref?: unknown } } }).embeddedSchemaType?.options;
    const target = o.ref ?? inner?.ref;
    const notes = [
      t.isRequired && 'required',
      typeof target === 'string' && `→ ${mongoose.models[target]?.collection.name ?? target}`,
      values.length > 0 &&
        (values.length > 10
          ? `one of ${values.length} values`
          : values.map((v) => `\`${String(v)}\``).join(' ')),
      typeof o.min === 'number' && `at least ${o.min}`,
    ].filter(Boolean);
    const row = `| \`${before}${path}\` | ${typeOf(t)} | ${cell(notes.join(', '))} |`;
    const sub = (t as { schema?: Schema }).schema;
    return [row, ...(sub ? fields(sub, `${before}${path}.`) : [])];
  });
}

const out = [
  '# What is in the database today',
  '',
  'Written by `npm run docs:db` from [`apps/backend/src/models`](../../apps/backend/src/models). Don’t edit it by hand.',
  '',
  'Every `number` that is money is a whole number of the currency’s smallest unit, and Mongoose refuses a fraction.',
  '[DATABASE_DESIGN.md](../DATABASE_DESIGN.md) explains the rules; [tables.md](tables.md) is the PostgreSQL design.',
];
const models = Object.values(mongoose.models).sort((a, b) =>
  a.collection.name.localeCompare(b.collection.name, 'en'),
);
const missing = models.filter((m) => !FOR[m.modelName]).map((m) => m.modelName);
const gone = Object.keys(FOR).filter((name) => !mongoose.models[name]);
if (gone.length) throw new Error(`No longer a model: ${gone.join(', ')}`);
if (missing.length) throw new Error(`Say in db-docs.ts what these are for: ${missing.join(', ')}`);

for (const m of models) {
  const name = m.collection.name;
  const indexes = m.schema.indexes().map(([keys, options]) => {
    const o = options as { unique?: boolean; expireAfterSeconds?: number; partialFilterExpression?: object };
    const on = Object.entries(keys)
      .map(([k, v]) => (v === -1 ? `${k} ↓` : v === 1 ? k : `${k} (${String(v)})`))
      .join(', ');
    return `- ${on}${o.unique ? ' · **unique**' : ''}${
      o.partialFilterExpression ? ` · only where \`${JSON.stringify(o.partialFilterExpression)}\`` : ''
    }${o.expireAfterSeconds === undefined ? '' : ` · **deletes itself** ${o.expireAfterSeconds ? `after ${Math.round(o.expireAfterSeconds / 86_400)} days` : 'at that time'}`}`;
  });
  out.push(
    '',
    `## ${name}`,
    '',
    `${FOR[m.modelName]}.${APPEND_ONLY.includes(name) ? ' **Can’t be changed or deleted.**' : ''}`,
    '',
    '| Field | Type | Rules |',
    '| --- | --- | --- |',
    ...fields(m.schema),
    ...(indexes.length ? ['', 'Indexes:', '', ...indexes] : []),
  );
}
const file = join(import.meta.dirname, '../../../documentation/database/collections.md');
writeFileSync(file, `${out.join('\n')}\n`);
console.log(`Wrote ${models.length} collections`);
process.exit(0);
