/**
 * Writes documentation/database/tables.md and documentation/diagrams/database.md from the models. CI fails if they are
 * out of date: npm run docs:db
 */
import { writeFileSync } from 'node:fs';
import { join } from 'node:path';
import { is, SQL } from 'drizzle-orm';
import { getTableConfig, PgArray, PgDialect, type AnyPgColumn } from 'drizzle-orm/pg-core';
import '../src/app';
import { columnName } from '../src/database/columns';
import { MODELS } from '../src/database/model';

const GROUPS: [string, Record<string, string>][] = [
  [
    'People and access',
    {
      accounts: 'A person, known by their phone number',
      role_grants: 'Which apps a person may use, and who approved it',
      sessions: 'One signed-in app on one phone. Only hashes of its keys',
      otp_codes: 'The sign-in code waiting for a number',
      risk_events: 'Something unusual about orders for other people. A sign to look at, never proof',
      sign_in_events: 'What happened when people signed in, as keyed hashes, to spot abuse',
      rate_limits: 'How often something was tried in a period',
      admin_users: 'KIOSK staff',
      admin_sessions: 'A signed-in member of staff',
      admin_roles: 'The staff roles: nine that come with KIOSK, and any the owner makes',
      admin_invitations: 'Someone asked to join the staff. Only a hash of the link',
      admin_resets: 'A link to choose a new staff password. Only its hash',
      admin_sign_ins: 'Every staff sign-in and refused try. Never changed',
      role_access: 'What each staff role may open and do, by version',
      approvals: 'A large change waiting for a second member of staff',
      audit_logs: 'Everything staff did, and what was refused',
      uploads: 'A file someone was allowed to send',
      consents: 'Each yes or no to offers and news, with the time and place',
      privacy_requests: 'Someone asked for a copy of their data, or for it to go',
      disclosures: 'What an authority was given, on what grounds, and who agreed',
      purges: 'Each time records past their date were removed',
    },
  ],
  [
    'Shops and what they sell',
    {
      businesses:
        'A shop: its own stock, staff, hours, Till and approval. A branch is a business with a `parent_id`',
      shop_hour_changes: 'Every change to when a shop is open, and who made it',
      staff: 'Who works in a business, and as what',
      applications: 'A registration of a business or rider, or new details for one, and where it stands',
      application_events: 'Every change of a registration, who made it and what they were told',
      categories: 'The kinds of shop, and what is under each. Staff change them',
      products: 'Something a business sells, with how many there are',
      price_changes: 'Every change to a price, from what to what, and who made it',
      stock_moves: 'Every change to stock, and why',
      counter_sales: 'A sale in the shop, outside KIOSK. None of this money is KIOSK’s',
      product_reports: 'A customer says a listing is wrong',
      favourites: 'Shops someone has saved',
      saved_products: 'Products someone has saved',
      licences: 'A shop’s licence to sell goods with a minimum age, and who checked it',
      restricted_events: 'Every sale, refusal and ID check for those goods, and every licence decision',
    },
  ],
  [
    'Orders and offers',
    {
      orders: 'An order. Amounts and rates are fixed when it is placed',
      addresses: 'Where someone wants things brought',
      recipients: 'Someone a buyer sends orders to, and where they are',
      order_changes: 'Each change to who an order goes to or where, and who made it. Never changed',
      order_events:
        'Every step, payment and PIN try of an order, who made it, and how far the rider was. The database writes the steps itself',
      shortages:
        'Something on an order the shop didn’t have, what it offered instead, and what the customer decided. Never changed after that',
      recipient_notices: 'Each SMS KIOSK owed somebody who receives an order, and whether it went',
      group_baskets: 'A basket several people fill',
      promotions: 'An offer, with or without a code. Without a business it is KIOSK’s',
      promotion_uses: 'Who used a code, as a keyed hash that outlives the account',
    },
  ],
  [
    'Riders and delivery',
    {
      riders: 'A rider: vehicle, status, last place and the cash they hold',
      jobs: 'One trip: a pickup and up to three deliveries',
      location_pings: 'The way a rider went on one trip',
      rider_shifts: 'When a rider went online and offline',
      zones: 'A neighbourhood KIOSK delivers to, with its edges on the map',
    },
  ],
  [
    'Money',
    {
      payments: 'Money asked for. Confirmed only after KIOSK asks the provider itself',
      refunds: 'Money to give back, who bears it and who decided',
      ledger_entries: 'The books: each row moves one amount from a credit account to a debit account',
      payouts: 'Money on its way to a business, a rider or a customer',
      commission_rules: 'A commission rate, from a date',
      campaigns: 'A paid placement. Off at launch',
      ad_events: 'Who saw or tapped an advert, as a keyed hash. Off at launch',
      subscriptions: 'The plan a business is on. Off at launch',
    },
  ],
  [
    'Rewards',
    {
      credit_moves: 'Every change to KIOSK credit',
      point_lots: 'Points from one order, used oldest first',
      point_moves: 'Every change to points',
      referrals: 'Who invited whom',
    },
  ],
  [
    'Running the platform',
    {
      config_versions: 'Fees, pay, limits and languages, by version',
      config_drafts: 'A setting someone is still working on. It changes nothing',
      countries: 'Which countries are open, and who signed each check',
      counters: 'Order numbers, scheduled runs and the subsidy budget used',
      notices: 'A message to one person, kept to read in the app',
      tickets: 'A question, a dispute, an appeal or an SOS, and how it was decided',
      ticket_files: 'Photos and papers sent as evidence. Never changed',
      contacts: 'A call or message from staff to someone, and how it went',
      ticket_events: 'Notes, replies and moves on a ticket',
      risk_assessments: 'Who the warning signs point at, why, and what a person made of it',
      cases: 'Something staff are looking into: a report or a signal, not proof',
      case_events: 'Evidence, notes and decisions on a case',
      incidents: 'A problem that needs a person. Opens and closes itself',
      faults: 'An unexpected error, with personal details taken out',
      app_starts: 'How apps started each day, by version. Counts only',
      releases: 'Each version of the API that has run',
      message_templates: 'Words for a message, kept to use again',
      broadcasts: 'A message to many people, and who agreed to it',
      broadcast_copies: 'One person’s copy of a message, so nobody gets it twice',
    },
  ],
];
const known = GROUPS.flatMap(([, tables]) => Object.keys(tables));
const names = MODELS.map((m) => m.name);
const wrong = [...known.filter((n) => !names.includes(n)), ...names.filter((n) => !known.includes(n))];
if (wrong.length)
  throw new Error(`Put each table in one group of db-docs.ts, and only tables: ${wrong.join(', ')}`);

const dialect = new PgDialect({ casing: 'snake_case' });
const say = (s: SQL) =>
  dialect
    .sqlToQuery(s.inlineParams())
    .sql.replace(/"\w+"\.(?=")/g, '')
    .replaceAll('"', '');
const cell = (s: string) => s.replaceAll('|', '\\|').replaceAll('\n', ' ');
const typeOf = (c: AnyPgColumn) =>
  c
    .getSQLType()
    .replace('timestamp with time zone', 'timestamptz')
    .replace(/ ?\(3\)/, '');
const parts = MODELS.map((m) => {
  const t = getTableConfig(m.table);
  const links = t.foreignKeys.map((f) => {
    const { columns, foreignTable } = f.reference();
    return {
      column: columnName(columns[0]!.name),
      to: getTableConfig(foreignTable).name,
      onDelete: f.onDelete,
    };
  });
  return { m, t, links };
});
const part = (name: string) => parts.find((p) => p.t.name === name)!;
const links = parts.reduce((n, p) => n + p.links.length, 0);

const md = [
  '# The database, table by table',
  '',
  'Written by `npm run docs:db` from [`apps/backend/src/models`](../../apps/backend/src/models). Don’t edit it by hand.',
  '[DATABASE_DESIGN.md](../DATABASE_DESIGN.md) explains the rules, and [the diagrams](../diagrams/database.md) show the links.',
  '',
  `${MODELS.length} tables, ${links} foreign keys. A \`bigint\` holds a whole number of the currency’s smallest unit, or a count.`,
  'A `jsonb` column is a list that belongs to its row and is only ever read and written with it.',
];
for (const [title, tables] of GROUPS) {
  md.push('', `## ${title}`);
  for (const [name, what] of Object.entries(tables)) {
    const { m, t, links } = part(name);
    md.push('', `### ${name}`, '', `${what}.`);
    if (m.options.appendOnly) md.push('', '**The database refuses any change or deletion.**');
    if (m.options.expires) {
      const [key, seconds] = m.options.expires;
      md.push(
        '',
        `Rows are deleted ${seconds ? `${Math.round(seconds / 86_400)} days after` : 'at'} \`${columnName(key)}\`.`,
      );
    }
    md.push('', '| Column | Type | |', '| --- | --- | --- |');
    for (const c of t.columns) {
      const link = links.find((l) => l.column === columnName(c.name));
      const values = (is(c, PgArray) ? c.baseColumn : c).enumValues ?? [];
      const start = c.default;
      const notes = [
        !c.notNull && 'optional',
        c.primary && 'the key',
        c.isUnique && 'can’t repeat',
        link &&
          `→ \`${link.to}\`${link.onDelete === 'cascade' ? ', goes with it' : link.onDelete === 'set null' ? ', emptied with it' : ''}`,
        values.length > 0 &&
          (values.length > 12 ? `one of ${values.length} values` : values.map((v) => `\`${v}\``).join(' ')),
        start !== undefined && `starts as \`${is(start, SQL) ? say(start) : JSON.stringify(start)}\``,
      ].filter(Boolean);
      md.push(`| \`${columnName(c.name)}\` | ${typeOf(c)} | ${cell(notes.join(', '))} |`);
    }
    const list = (label: string, rows: string[]) => {
      if (rows.length) md.push('', `${label}:`, '', ...rows.map((r) => `- ${r}`));
    };
    // The lists of allowed values are in the table above.
    list(
      'Must be true',
      t.checks
        .filter((c) => !/ in \(| <@ | ~ '\^\[0-9a-f\]/.test(say(c.value)))
        .map((c) => `\`${say(c.value)}\``),
    );
    list(
      'Indexes',
      t.indexes.map(({ config: i }) => {
        const on = i.columns.map((c) => {
          if (is(c, SQL)) return say(c);
          const { name, indexConfig } = c as unknown as { name: string; indexConfig?: { order?: string } };
          return `${columnName(name)}${indexConfig?.order === 'desc' ? ' ↓' : ''}`;
        });
        return `\`${on.join(', ')}\`${i.unique ? ' · **can’t repeat**' : ''}${
          i.method && i.method !== 'btree' ? ` · ${i.method}` : ''
        }${i.where ? ` · only where \`${say(i.where)}\`` : ''}`;
      }),
    );
  }
}

const erd = [
  '# Database diagrams',
  '',
  'Written by `npm run docs:db` with [the table list](../database/tables.md). Don’t edit them by hand. Each part shows its own',
  'tables with their keys, amounts and states, and other parts’ tables as empty boxes. Links to the member of staff who signed',
  'something are left out.',
];
for (const [title, tables] of GROUPS) {
  const own = new Set(Object.keys(tables));
  const lines = Object.keys(tables).flatMap((name) => {
    const { t, links } = part(name);
    const rows = t.columns.flatMap((c) => {
      const column = columnName(c.name);
      const keys = [
        c.primary && 'PK',
        links.some((l) => l.column === column) && 'FK',
        c.isUnique && 'UK',
      ].filter(Boolean);
      if (!keys.length && !/amount|total|status|balance|stock|debit|credit|earnings|^net$|cash/.test(column))
        return [];
      return `    ${typeOf(c).replace(/\W+/g, '_').replace(/_$/, '')} ${column}${keys.length ? ` ${keys.join(', ')}` : ''}`;
    });
    const drawn = links
      .filter((l) => l.to !== 'admin_users' || own.has('admin_users'))
      .map((l) => {
        const c = t.columns.find((x) => columnName(x.name) === l.column)!;
        return `  ${l.to} ${c.notNull ? '||' : '|o'}--${c.isUnique ? 'o|' : 'o{'} ${name} : "${l.column}"`;
      });
    return [`  ${name} {`, ...rows, '  }', ...drawn];
  });
  erd.push('', `## ${title}`, '', '```mermaid', 'erDiagram', ...lines, '```');
}

const docs = join(import.meta.dirname, '../../../documentation');
writeFileSync(join(docs, 'database/tables.md'), `${md.join('\n')}\n`);
writeFileSync(join(docs, 'diagrams/database.md'), `${erd.join('\n')}\n`);
console.log(`Wrote ${MODELS.length} tables and ${links} links`);
process.exit(0);
