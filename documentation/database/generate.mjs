// Writes tables.md and the diagrams in ../diagrams/database.md from a database that has target-schema.sql loaded:
//   node documentation/database/generate.mjs "postgresql://user@localhost/kiosk_design"
import { execFileSync } from 'node:child_process';
import { writeFileSync } from 'node:fs';
import { join } from 'node:path';

const url = process.argv[2] ?? process.env.DESIGN_DATABASE_URL;
if (!url) throw new Error('Give the address of a scratch database with target-schema.sql loaded.');
const ask = (sql) =>
  JSON.parse(
    execFileSync('psql', [url, '-At', '-c', `select coalesce(json_agg(q), '[]') from (${sql}) q`], {
      encoding: 'utf8',
      maxBuffer: 1e8,
    }),
  );

const tables = ask(`select relname as name, oid::int, obj_description(oid) as note, relrowsecurity as rls,
  exists (select 1 from pg_trigger where tgrelid = c.oid and tgname = 'history') as history
  from pg_class c where relkind = 'r' and relnamespace = 'public'::regnamespace and relname <> 'spatial_ref_sys' order by oid`);
const columns =
  ask(`select attrelid::int as t, attname as name, format_type(atttypid, atttypmod) as type, attnotnull as nn,
  pg_get_expr(d.adbin, d.adrelid) as def, a.attidentity as ident, a.attgenerated as gen
  from pg_attribute a left join pg_attrdef d on d.adrelid = attrelid and d.adnum = attnum
  where attnum > 0 and not attisdropped and attrelid in (select oid from pg_class where relkind = 'r' and relnamespace = 'public'::regnamespace) order by attrelid, attnum`);
const rules =
  ask(`select conrelid::int as t, contype as kind, pg_get_constraintdef(c.oid) as def, confrelid::regclass::text as target,
  (select array_agg(attname::text order by attnum) from pg_attribute where attrelid = conrelid and attnum = any(conkey)) as cols
  from pg_constraint c where connamespace = 'public'::regnamespace and conrelid <> 0 order by contype, conname`);
const indexes =
  ask(`select indrelid::int as t, pg_get_indexdef(indexrelid) as def, indisunique as uniq from pg_index i
  join pg_class c on c.oid = i.indexrelid where c.relnamespace = 'public'::regnamespace
  and not exists (select 1 from pg_constraint where conindid = indexrelid) order by c.relname`);
const enums =
  ask(`select typname as name, array_agg(enumlabel::text order by enumsortorder) as values from pg_type t
  join pg_enum e on e.enumtypid = t.oid group by typname order by typname`);

const GROUPS = [
  ['Places', 'countries country_checks regions cities neighbourhoods delivery_zones'],
  [
    'People and access',
    'users user_sessions spent_refresh_keys otp_codes sign_in_events user_roles roles permissions role_permissions admin_users admin_sessions admin_user_roles uploads',
  ],
  [
    'Customers and rewards',
    'customers customer_preferences customer_addresses customer_favourites customer_credit_moves loyalty_lots loyalty_moves referrals',
  ],
  [
    'Businesses',
    'businesses business_branches business_staff business_documents business_verifications business_payout_accounts business_subscriptions ad_campaigns',
  ],
  [
    'Things for sale',
    'categories country_categories products product_variants product_images product_attributes inventory inventory_movements product_reports',
  ],
  [
    'Baskets and offers',
    'carts cart_items saved_carts promotions promotion_products coupons coupon_uses commission_rules',
  ],
  [
    'Orders',
    'orders order_items order_status_transitions order_status_history order_cancellations order_notes order_promotions order_ratings order_economics counter_sales',
  ],
  [
    'Riders and delivery',
    'riders rider_vehicles rider_documents rider_locations delivery_trips deliveries delivery_assignments delivery_proofs location_pings',
  ],
  ['Payments', 'payments payment_attempts payment_callbacks payment_reconciliations refunds refund_payouts'],
  [
    'The books',
    'financial_accounts ledger_transactions ledger_entries account_snapshots business_settlements rider_payouts platform_expenses subsidy_budgets',
  ],
  [
    'Running the platform',
    'notifications support_tickets disputes audit_logs system_settings outbox_events incidents',
  ],
].map(([title, names]) => [title, names.split(' ').map((n) => tables.find((t) => t.name === n) ?? n)]);
const grouped = GROUPS.flatMap(([, list]) => list);
const stray = [
  ...grouped.filter((t) => typeof t === 'string'),
  ...tables.filter((t) => !grouped.includes(t)).map((t) => t.name),
];
if (stray.length) throw new Error(`Not in exactly one group: ${stray.join(', ')}`);

const cell = (s) => String(s).replaceAll('|', '\\|').replaceAll('\n', ' ');
const short = (type) =>
  type
    .replace('timestamp with time zone', 'timestamptz')
    .replace('time without time zone', 'time')
    .replace('character', 'char');
const about = (t) => t.note.split('|');
const md = [
  '# The relational design, table by table',
  '',
  'Written by [`generate.mjs`](generate.mjs) from a PostgreSQL 16 database with [`target-schema.sql`](target-schema.sql) loaded.',
  'Don’t edit it by hand. **KIOSK doesn’t use these tables today**: [collections.md](collections.md) is what runs.',
  '',
  `${tables.length} tables. \`money_amount\` is a \`bigint\` that can’t be negative. Keys are UUIDs, except for short names people choose and`,
  'for rows that are only ever added, which count up.',
  '',
  '| List | Values |',
  '| --- | --- |',
  ...enums.map((e) => `| \`${e.name}\` | ${e.values.map((v) => `\`${v}\``).join(' ')} |`),
];
for (const [title, list] of GROUPS) {
  md.push('', `## ${title}`);
  for (const t of list) {
    const [what, removal, keep] = about(t);
    const mine = rules.filter((r) => r.t === t.oid);
    const key = mine.find((r) => r.kind === 'p');
    const say = (label, rows) =>
      rows.length && md.push('', `${label}:`, '', ...rows.map((r) => `- \`${r}\``));
    md.push(
      '',
      `### ${t.name}`,
      '',
      `${what}.`,
      '',
      `Key: \`${key.cols.join(', ')}\`. Removed: ${removal}. Kept: ${keep}.${t.history ? ' **The database refuses any change or deletion.**' : ''}${t.rls ? ' **Rows of other shops are hidden by the database.**' : ''}`,
      '',
      '| Column | Type | |',
      '| --- | --- | --- |',
      ...columns
        .filter((c) => c.t === t.oid)
        .map(
          (c) =>
            `| \`${c.name}\` | ${cell(short(c.type))} | ${cell(
              [
                c.nn ? '' : 'optional',
                c.ident
                  ? 'counts up'
                  : c.gen
                    ? `worked out: \`${c.def}\``
                    : c.def
                      ? `starts as \`${short(c.def)}\``
                      : '',
              ]
                .filter(Boolean)
                .join(', '),
            )} |`,
        ),
    );
    say(
      'Points to',
      mine.filter((r) => r.kind === 'f').map((r) => r.def.replace('FOREIGN KEY ', '')),
    );
    say('Can’t repeat', [
      ...mine.filter((r) => r.kind === 'u').map((r) => r.def.replace('UNIQUE ', '')),
      ...indexes.filter((i) => i.t === t.oid && i.uniq).map((i) => i.def.replace(/^.* USING \w+ /, '')),
    ]);
    say(
      'Must be true',
      mine.filter((r) => 'cx'.includes(r.kind)).map((r) => r.def.replace(/^CHECK /, '')),
    );
    say(
      'Indexes',
      indexes.filter((i) => i.t === t.oid && !i.uniq).map((i) => i.def.replace(/^.* USING /, '')),
    );
  }
}
writeFileSync(join(import.meta.dirname, 'tables.md'), `${md.join('\n')}\n`);

const erd = [
  '# Database diagrams: the relational design',
  '',
  'Written by [`generate.mjs`](../database/generate.mjs) from the same database as [tables.md](../database/tables.md). Don’t edit',
  'them by hand. Each part shows its own tables with their keys, and other parts’ tables as empty boxes. Links to staff who',
  'signed something, and to `countries`, are left out: nearly every table has them.',
];
const hide = new Set(['countries', 'admin_users', 'uploads', 'roles']);
for (const [title, list] of GROUPS) {
  const own = new Set(list.map((t) => t.name));
  const lines = [];
  for (const t of list) {
    const mine = rules.filter((r) => r.t === t.oid);
    const pk = mine.find((r) => r.kind === 'p').cols;
    const fks = mine.filter((r) => r.kind === 'f');
    const uniques = mine.filter((r) => r.kind === 'u').map((r) => r.cols.join());
    lines.push(`  ${t.name} {`);
    for (const c of columns.filter((c) => c.t === t.oid)) {
      const k = [
        pk.includes(c.name) && 'PK',
        fks.some((f) => f.cols.includes(c.name)) && 'FK',
        uniques.includes(c.name) && 'UK',
      ].filter(Boolean);
      const important = k.length || /amount|total|status|balance|on_hand|side|earnings|net/.test(c.name);
      if (important)
        lines.push(
          `    ${short(c.type)
            .replace(/[^\w]+/g, '_')
            .replace(/_$/, '')} ${c.name}${k.length ? ` ${k.join(', ')}` : ''}`,
        );
    }
    lines.push('  }');
    const seen = new Set();
    for (const f of fks) {
      const target = f.target;
      if ((hide.has(target) && !own.has(target)) || seen.has(target + f.cols)) continue;
      seen.add(target + f.cols);
      const link = f.cols.filter((c) => !['country', 'currency'].includes(c));
      const cols = link.length ? link : f.cols;
      const one = cols.join() === pk.join() || uniques.includes(cols.join());
      const optional = columns.some((c) => c.t === t.oid && cols.includes(c.name) && !c.nn);
      lines.push(
        `  ${target} ${optional ? '|o' : '||'}--${one ? 'o|' : 'o{'} ${t.name} : "${cols.join(' + ')}"`,
      );
    }
  }
  erd.push('', `## ${title}`, '', '```mermaid', 'erDiagram', ...lines, '```');
}
writeFileSync(join(import.meta.dirname, '../diagrams/database.md'), `${erd.join('\n')}\n`);
process.stdout.write(`Wrote ${tables.length} tables\n`);
