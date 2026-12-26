import { APPLICATION_STATUS_LABELS, BLOCKS, type AdminSection, type Block } from '@kiosk/shared-types';
import {
  adminBusinessBoard,
  adminDispatch,
  adminFinanceNow,
  adminHealth,
  adminLive,
  adminNow,
  adminOrders,
  adminPromotions,
  adminRiderBoard,
  adminSalesBoard,
  adminTickets,
  applicationsResponse,
  type AdminUser,
} from '@kiosk/validation';
import Link from 'next/link';
import { cache, Suspense, type ReactNode } from 'react';
import { ApiFailure, call } from '@/lib/api';
import {
  ago,
  categoryLabel,
  date,
  ksh,
  minutes,
  PRIORITY,
  SECTIONS,
  share,
  tone,
  whole,
  words,
  rightNow,
} from '@/lib/format';
import { Sales } from './boards';
import { DispatchTable } from './dispatch';
import { Live } from './live';
import { HealthCard, Lines, Problems } from './now';
import { OrderFeed } from './order-feed';
import { OrdersTable } from './orders';
import { Chip, Table } from './parts';
import { Again } from './again';

type Asked = { me: AdminUser; days: number };
const get = <S extends Parameters<typeof call>[2]>(path: string, schema: S) =>
  call('GET', `/v1/admin${path}`, schema);
// Two blocks that need the same answer ask once.
const money = cache(() => get('/boards/finance', adminFinanceNow));
const now = cache(() => get('/now', adminNow));
const sales = cache((days: number) => get(`/boards/sales?days=${days}`, adminSalesBoard));
/** The boards count a week or more. */
const week = (days: number) => Math.max(7, days);
const may = (me: AdminUser, section: AdminSection) => me.sections.includes(section);

function Card({
  block,
  open,
  note,
  children,
}: {
  block: Block;
  open?: [string, string] | false;
  note?: string;
  children: ReactNode;
}) {
  return (
    <section aria-label={BLOCKS[block].label}>
      <div className="mb-2 flex flex-wrap items-end justify-between gap-2">
        <div>
          <h2 className="text-base">{BLOCKS[block].label}</h2>
          {note && <p className="text-[13px] text-muted">{note}</p>}
        </div>
        {open && (
          <Link className="link text-[13px]" href={open[0]} prefetch={false}>
            {open[1]}
          </Link>
        )}
      </div>
      {children}
    </section>
  );
}

/** What a super admin runs the platform with. Each is shown to whoever may open it. */
const MANAGE: [string, string, string, AdminSection][] = [
  ['Customers', 'Accounts, limits and credit', '/customers', 'customers'],
  ['Businesses', 'Shops, branches and approval', '/businesses', 'businesses'],
  ['Riders', 'Papers, cash and suspension', '/riders', 'riders'],
  ['Administrators', 'Invite, change and suspend staff', '/team/people', 'admins'],
  ['Roles and permissions', 'What each role may do', '/team/roles', 'roles'],
  ['Countries', 'Where KIOSK is open', '/settings/countries', 'settings'],
  ['Delivery zones', 'Neighbourhoods and their fees', '/zones', 'zones'],
  ['Pricing', 'Delivery and service fees', '/settings/prices/delivery', 'settings'],
  ['Commissions', 'By kind of business and by shop', '/settings/commission', 'settings'],
  ['Configuration', 'Every other setting', '/settings', 'settings'],
];

const DRAW: Record<Block, (asked: Asked) => Promise<ReactNode> | ReactNode> = {
  live: async ({ me }) => {
    const [live, n] = await Promise.all([get('/live', adminLive), now()]);
    return (
      <Live
        asOf={rightNow()}
        live={live}
        orders={n.orders}
        mayReveal={me.powers.includes('reveal')}
        lists={false}
        aside={<Problems problems={n.problems} most={5} narrow />}
      />
    );
  },
  problems: async () => <Problems problems={(await now()).problems} most={4} />,
  feed: async () => {
    const { orders } = await now();
    return orders && <OrderFeed orders={orders} />;
  },
  unassigned: async () => {
    const d = await get('/dispatch', adminDispatch);
    return (
      <Card
        block="unassigned"
        note={`${whole(d.jobs.length)} waiting, ${whole(d.free)} riders free`}
        open={['/dispatch', 'Open dispatch']}
      >
        <DispatchTable jobs={d.jobs.slice(0, 5)} />
      </Card>
    );
  },
  late: async () => {
    const d = await get('/orders?view=late', adminOrders);
    return (
      <Card block="late" note="Past the hour customers are promised" open={['/live/issues', 'All issues']}>
        <OrdersTable rows={d.rows.slice(0, 6)} empty="None. Every open order is within its hour." />
      </Card>
    );
  },
  health: async () => (
    <HealthCard board={(await get('/health', adminHealth)).board} path={SECTIONS.health.path} />
  ),
  manage: ({ me }) => (
    <Card block="manage">
      <ul className="grid grid-cols-2 gap-3 md:grid-cols-3 xl:grid-cols-5">
        {MANAGE.filter(([, , , section]) => may(me, section)).map(([label, note, path]) => (
          <li key={path}>
            <Link href={path} prefetch={false} className="card block h-full px-4 py-3 hover:border-navy">
              <span className="block font-semibold">{label}</span>
              <span className="block text-xs text-muted">{note}</span>
            </Link>
          </li>
        ))}
      </ul>
    </Card>
  ),
  owed: async ({ me }) => {
    const { owed } = await money();
    const to = (s: AdminSection, path: string) => (may(me, s) ? path : undefined);
    return (
      <Lines
        title={BLOCKS.owed.label}
        note="It isn’t KIOSK’s, so it is never counted as revenue."
        rows={[
          ['Businesses', ksh(owed.businesses), to('payouts', '/payouts?view=business')],
          ['Riders', ksh(owed.riders), to('payouts', '/payouts?view=rider')],
          ['Payouts on their way', ksh(owed.onTheWay), to('payouts', '/payouts?view=sending')],
          ['Refunds approved, not sent', ksh(owed.refunds), to('refunds', '/refunds?view=approved')],
          ['Customers’ KIOSK credit', ksh(owed.credit)],
          [
            'Payments without an order',
            ksh(owed.unmatched),
            to('transactions', '/transactions?view=unmatched'),
          ],
        ]}
      />
    );
  },
  collected: async () => {
    const f = await money();
    return (
      <Lines
        title={BLOCKS.collected.label}
        note="This month, by where it arrived."
        rows={
          f.collected.length
            ? f.collected.map((c) => [c.label, ksh(c.amounts.month)])
            : [['Nothing yet', ksh(0)]]
        }
        open={['/finance/overview', 'Every period']}
      />
    );
  },
  checks: async ({ me }) => {
    const { checks: c } = await money();
    const check = (n: number) => <Chip tone={n ? 'orange' : 'green'}>{n ? whole(n) : 'None'}</Chip>;
    const to = (s: AdminSection, path: string) => (may(me, s) ? path : undefined);
    return (
      <Lines
        title={BLOCKS.checks.label}
        note={
          c.checkedAt ? `Checked every hour, last ${ago(c.checkedAt)} ago` : 'The hourly check hasn’t run yet'
        }
        open={['/finance/reconciliation', 'Reports']}
        rows={[
          [
            'Debits equal credits',
            <Chip key="b" tone={c.balanced ? 'green' : 'red'}>
              {c.balanced ? 'Yes' : 'No'}
            </Chip>,
            '/finance/ledger',
          ],
          [
            'Problems the check found',
            c.checkedAt ? check(c.ledgerProblems) : <Chip key="p">Not checked yet</Chip>,
          ],
          [
            'Payments without an answer',
            check(c.paymentsWaiting),
            to('transactions', '/transactions?view=pending'),
          ],
          [
            'Payments without an order',
            check(c.unmatched),
            to('transactions', '/transactions?view=unmatched'),
          ],
          ['Payouts failed or unconfirmed', check(c.payoutsFailed), to('payouts', '/payouts?view=attention')],
        ]}
      />
    );
  },
  applications: async () => {
    const { rows, total } = await get('/applications?role=business', applicationsResponse);
    return (
      <Card block="applications" open={['/approvals', 'All applications']}>
        <Table cols={['Business', 'Status', 'Waiting']} count={total} empty="Nobody is waiting.">
          {rows.slice(0, 6).map((a) => (
            <tr key={a.id}>
              <td>
                <Link className="link font-semibold" href={`/approvals/${a.id}`}>
                  {a.title}
                </Link>
              </td>
              <td>
                <Chip tone={tone(a.status)}>{APPLICATION_STATUS_LABELS[a.status]}</Chip>
              </td>
              <td className="whitespace-nowrap">{a.submittedAt ? ago(a.submittedAt) : '–'}</td>
            </tr>
          ))}
        </Table>
      </Card>
    );
  },
  sellers: async ({ days }) => {
    const b = await get(`/boards/businesses?days=${week(days)}`, adminBusinessBoard);
    return (
      <Card
        block="sellers"
        note={`By delivered sales in ${week(days)} days`}
        open={[`/analytics/businesses?days=${week(days)}`, 'All figures']}
      >
        <Table
          cols={['Business', '#Orders', '#Delivered', '#Sales']}
          count={b.best.length}
          empty="No sales yet."
        >
          {b.best.slice(0, 6).map((x) => (
            <tr key={x.id}>
              <td>
                <Link className="font-semibold hover:underline" href={`/businesses/${x.id}`}>
                  {x.name}
                </Link>
              </td>
              <td className="num">{whole(x.orders)}</td>
              <td className="num">{whole(x.delivered)}</td>
              <td className="num font-semibold">{ksh(x.sales)}</td>
            </tr>
          ))}
        </Table>
      </Card>
    );
  },
  riderboard: async ({ days }) => {
    const b = await get(`/boards/riders?days=${week(days)}`, adminRiderBoard);
    return (
      <Card
        block="riderboard"
        note={`Last ${week(days)} days, most delivered first`}
        open={[`/analytics/riders?days=${week(days)}`, 'All riders']}
      >
        <Table
          cols={['Rider', '#Delivered', '#Failed', '#Late', '#Usual trip']}
          count={b.riders.length}
          empty="No deliveries in this period."
        >
          {b.riders.slice(0, 6).map((r) => (
            <tr key={r.id}>
              <td>
                <Link className="font-semibold hover:underline" href={`/riders/${r.id}`}>
                  {r.name}
                </Link>
              </td>
              <td className="num">{whole(r.delivered)}</td>
              <td className="num">{whole(r.failed)}</td>
              <td className="num">{whole(r.late)}</td>
              <td className="num">{minutes(r.minutes)}</td>
            </tr>
          ))}
        </Table>
      </Card>
    );
  },
  tickets: () => queue('tickets', 'support'),
  disputes: () => queue('disputes', 'disputes'),
  offers: async () => {
    const d = await get('/promotions', adminPromotions);
    const running = d.promotions.filter((p) => ['running', 'nearly_spent', 'scheduled'].includes(p.state));
    return (
      <Card block="offers" open={['/promotions?view=coupons', 'All coupons']}>
        <Table
          cols={['Code', 'Offer', '#Used', 'Spent', 'Ends', 'Status']}
          count={running.length}
          empty="No code is running."
        >
          {running.slice(0, 6).map((p) => (
            <tr key={p.id}>
              <td className="font-bold">{p.code}</td>
              <td>{p.name}</td>
              <td className="num">{whole(p.redemptions)}</td>
              <td className="whitespace-nowrap">
                {p.budget === null ? ksh(p.spent) : `${ksh(p.spent)} of ${whole(p.budget)}`}
              </td>
              <td className="whitespace-nowrap">{date(p.endsAt)}</td>
              <td>
                <Chip tone={tone(p.state)}>{words(p.state)}</Chip>
              </td>
            </tr>
          ))}
        </Table>
      </Card>
    );
  },
  categories: async ({ days }) => {
    const b = await sales(week(days));
    return (
      <Card block="categories" open={['/analytics/categories', 'Category reports']}>
        <Sales
          first="Category"
          rows={b.byCategory.slice(0, 6).map((c) => ({ ...c, name: categoryLabel(c.category) }))}
        />
      </Card>
    );
  },
  places: async ({ days }) => {
    const b = await sales(week(days));
    return (
      <Card block="places" open={['/analytics/places', 'Geographic reports']}>
        <Table
          cols={['Neighbourhood', '#Orders', '#Delivered', '#Sales']}
          count={b.places.length}
          empty="No orders in this period."
        >
          {b.places.slice(0, 6).map((p) => (
            <tr key={p.estate ?? ''}>
              <td className="font-semibold">{p.estate ?? 'Collected by the customer'}</td>
              <td className="num">{whole(p.orders)}</td>
              <td className="num">{share(p.delivered, p.orders)}</td>
              <td className="num font-semibold">{ksh(p.gmv)}</td>
            </tr>
          ))}
        </Table>
      </Card>
    );
  },
};
async function queue(block: Block, section: 'support' | 'disputes') {
  const d = await get(`/${section}?view=open`, adminTickets);
  return (
    <Card block={block} open={[`/${section}`, `All ${whole(d.open)} open`]}>
      <Table
        cols={['From', 'Message', 'Priority', 'Handled by', 'Age']}
        count={d.rows.length}
        empty="Nothing is open."
      >
        {d.rows.slice(0, 6).map((t) => (
          <tr key={t.id}>
            <td className="font-semibold whitespace-nowrap">
              <Link className="hover:underline" href={`/${section}/${t.id}`}>
                {t.from}
              </Link>
            </td>
            <td className="max-w-xs">
              <span className="line-clamp-1">{t.message}</span>
            </td>
            <td>
              <Chip tone={PRIORITY[t.priority]}>{words(t.priority)}</Chip>
            </td>
            <td>{t.owner ?? <span className="font-semibold text-orange-text">Nobody yet</span>}</td>
            <td className="whitespace-nowrap">{ago(t.at)}</td>
          </tr>
        ))}
      </Table>
    </Card>
  );
}

/** One that can't be loaded says so, and the rest of the dashboard stays. */
async function Draw({ block, ...asked }: { block: Block } & Asked) {
  try {
    return await DRAW[block](asked);
  } catch (e) {
    if (!(e instanceof ApiFailure)) throw e;
    return <Again what={BLOCKS[block].label} why={e.message} />;
  }
}
const Waiting = ({ block }: { block: Block }) => (
  <div
    role="status"
    aria-label={`Loading ${BLOCKS[block].label.toLowerCase()}`}
    className={`card animate-pulse space-y-3 ${block === 'live' ? 'h-[420px]' : 'h-52'}`}
  >
    <div className="h-4 w-1/3 rounded bg-chip" />
    <div className="h-3 w-full rounded bg-chip" />
    <div className="h-3 w-5/6 rounded bg-chip" />
    <div className="h-3 w-2/3 rounded bg-chip" />
  </div>
);

const WIDE: Block[] = ['live', 'manage', 'late', 'unassigned', 'problems'];
/** The map already holds the latest orders and what needs a person. */
export const drawn = (blocks: Block[]) =>
  blocks.filter((b) => !(blocks.includes('live') && (b === 'problems' || b === 'feed')));
export const Blocks = ({ blocks, ...asked }: { blocks: Block[] } & Asked) =>
  drawn(blocks).map((block) => (
    <div key={block} className={`min-w-0 ${WIDE.includes(block) ? 'xl:col-span-2' : ''}`}>
      <Suspense fallback={<Waiting block={block} />}>
        <Draw block={block} {...asked} />
      </Suspense>
    </div>
  ));
