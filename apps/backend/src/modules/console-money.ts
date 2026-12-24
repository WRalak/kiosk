import { hasPower } from '@kiosk/shared-types';
import { formatPhone, formatMoney } from '@kiosk/utilities';
import {
  adminFinance,
  adminLedger,
  adminPayouts,
  adminRefunds,
  adminTransactions,
  approvePayoutsBody,
  approvePayoutsResponse,
  expenseBody,
  holdBody,
  ledgerQuery,
  matchBody,
  objectId,
  okResponse,
  pageQuery,
  preparedResponse,
  preparePayoutsBody,
  reasonBody,
  refundDecisionBody,
  REPORTS,
  REPORT_KEYS,
  reportFile,
  reportFilters,
  reportQuery,
  resolvePayoutBody,
  transferBody,
} from '@kiosk/validation';
import type { Types } from 'mongoose';
import { type ClientSession } from 'mongoose';
import { z } from 'zod';
import type { Deps } from '../app';
import { ApiError, notFound } from '../http/errors';
import type { Api } from '../http/route';
import { adminOf, checkSection, guards } from '../middleware/auth';
import { LEDGER_ACCOUNTS, LedgerEntry, Payout, type LedgerType } from '../models/finance';
import { Account } from '../models/identity';
import { Business, Order, Rider } from '../models/marketplace';
import { Payment, Refund } from '../models/payments';
import { orderArrived } from '../services/events';
import { dayStart, REAL, toPayout } from '../services/finance';
import { configAt } from '../services/config';
import { balance, post, reverse, trialBalance } from '../services/ledger';
import { marginNow } from '../services/margin';
import { notify } from '../services/notify';
import { checkPayment, matchPayment } from '../services/payments';
import {
  approve,
  cancelPayout,
  prepareBatch,
  refundPayout,
  returnPayment,
  settle,
  UNMATCHED,
} from '../services/payouts';
import { buckets, payeeNames, profitabilityOf, rangeOf, reportFileOf } from '../services/reports';
import { approveRefund } from '../services/settle';
import { act, like, needPower, PAGE, paging, phoneLike, record } from './console';

/** One figure for each group, for the cards at the top of a page. */
const tally = async (model: typeof Payment | typeof Payout | typeof Refund, match: object, field: string) => {
  const [row] = await (model as typeof Payment).aggregate<{ count: number; amount: number }>([
    { $match: match },
    { $group: { _id: null, count: { $sum: 1 }, amount: { $sum: `$${field}` } } },
  ]);
  return { count: row?.count ?? 0, amount: row?.amount ?? 0 };
};
/** The same form sent twice. */
const once = async <T>(work: Promise<T>): Promise<T> => {
  try {
    return await work;
  } catch (err) {
    if ((err as { code?: number }).code === 11000)
      throw new ApiError(409, 'ALREADY_RECORDED', 'This has already been recorded.');
    throw err;
  }
};

export function consoleMoneyRoutes(api: Api, deps: Deps): void {
  const { requireSection, adminSignedIn } = guards(deps);
  const common = { tag: 'Admin: money', security: 'admin' } as const;
  const id = z.object({ id: objectId });

  // ---- Finance ----
  const finance = { ...common, use: requireSection('finance') } as const;

  api.route({
    ...finance,
    method: 'get',
    path: '/v1/admin/finance',
    summary: 'Revenue, margins, costs and what is owed, from the ledger',
    query: reportFilters,
    response: adminFinance,
    handler: async ({ query }) => {
      const range = rangeOf(query);
      const length = range.to.getTime() - range.from.getTime();
      if (length <= 0 || length > 400 * 86_400_000)
        throw new ApiError(400, 'BAD_RANGE', 'Choose a period of up to a year.');
      const before = { from: new Date(range.from.getTime() - length), to: range.from };
      const weekly = buckets(range, length > 100 * 86_400_000 ? 'month' : 'week');
      const [summary, previous, book, balances, weeks] = await Promise.all([
        profitabilityOf(query, range),
        profitabilityOf(query, before),
        trialBalance(REAL),
        Promise.all(
          (
            [
              'business_payable',
              'rider_payable',
              'payouts_in_transit',
              'refunds_payable',
              'customer_credit',
              'rider_cash',
            ] as const
          ).map((account) => balance(account, REAL)),
        ),
        Promise.all(weekly.map(async (w) => ({ w, p: await profitabilityOf(query, w) }))),
      ]);
      const [owedToBusinesses, owedToRiders, payoutsOnTheirWay, refundsWaiting, customerCredit, cash] =
        balances as [number, number, number, number, number, number];
      return {
        from: range.from.toISOString(),
        to: range.to.toISOString(),
        summary,
        previous,
        owedToBusinesses,
        owedToRiders,
        payoutsOnTheirWay,
        refundsWaiting,
        customerCredit,
        cashWithRiders: cash,
        subsidy: (await marginNow()).subsidy,
        weeks: weeks.map(({ w, p }) => ({
          label: w.label,
          orders: p.completedOrders,
          gmv: p.gmv,
          commission: p.commission,
          deliveryMargin: p.deliveryMargin,
          serviceFees: p.serviceFees,
          refunds: p.refunds,
          net: p.netRevenue,
        })),
        balanced: book.balanced,
        accounts: book.accounts.map((a) => ({ account: a.account, kind: a.kind, balance: a.balance })),
      };
    },
  });

  api.route({
    ...finance,
    method: 'get',
    path: '/v1/admin/ledger',
    summary: 'Every double entry, newest first',
    query: ledgerQuery,
    response: adminLedger,
    handler: async ({ query }) => {
      const match: object = {
        ...(query.type !== 'all' && { type: query.type as LedgerType }),
        ...(query.account !== 'all' &&
          query.account in LEDGER_ACCOUNTS && {
            $or: [{ debit: query.account }, { credit: query.account }],
          }),
        ...(query.q && { reference: like(query.q) }),
      };
      const { skip, limit } = paging(query.page);
      const [rows, total] = await Promise.all([
        LedgerEntry.find(match).sort({ at: -1, _id: -1 }).skip(skip).limit(limit),
        LedgerEntry.countDocuments(match),
      ]);
      const reversed = new Set(
        (await LedgerEntry.find({ reverses: { $in: rows.map((r) => r._id) } }).select('reverses')).map((r) =>
          String(r.reverses),
        ),
      );
      return {
        rows: rows.map((r) => ({
          id: String(r._id),
          at: r.at.toISOString(),
          type: r.type,
          debit: r.debit,
          credit: r.credit,
          amount: r.amount,
          reference: r.reference,
          actor: r.actor,
          orderId: r.orderId ? String(r.orderId) : null,
          reversed: reversed.has(String(r._id)) || Boolean(r.reverses),
          simulated: r.simulated,
        })),
        total,
        page: query.page,
        pageSize: PAGE,
      };
    },
  });

  /** The rest belong to an order, payment, payout or reward, and undoing only the ledger side would make the
   *  two disagree. Those are put right with a refund, a payout action or customer credit. */
  const REVERSIBLE: LedgerType[] = [
    'commission',
    'rider_earning',
    'operating_expense',
    'transfer',
    'processing_fee',
    'subscription_payment',
  ];
  api.route({
    ...finance,
    method: 'post',
    path: '/v1/admin/ledger/:id/reverse',
    summary: 'Correct an entry with an equal and opposite one',
    params: id,
    body: reasonBody,
    response: okResponse,
    handler: async ({ params, body }, req) => {
      await needPower(req, 'ledger');
      const entry = await LedgerEntry.findById(params.id);
      if (!entry) throw notFound('Entry not found.');
      if (!REVERSIBLE.includes(entry.type))
        throw new ApiError(
          409,
          'USE_ITS_PAGE',
          'This entry belongs to a payment, payout, refund or reward. Change it from that page instead.',
        );
      await act(
        req,
        `Reversed a ${entry.type} entry of ${formatMoney(entry.amount)}: ${body.reason}`,
        `${entry.reference} (${params.id})`,
        (session) => reverse(entry._id, body.reason, adminOf(req).user.email, session),
      );
      return { ok: true as const };
    },
  });

  api.route({
    ...finance,
    method: 'post',
    path: '/v1/admin/expenses',
    summary: 'Record a running cost',
    body: expenseBody,
    response: okResponse,
    handler: async ({ body }, req) => {
      await needPower(req, 'ledger');
      const at = new Date(`${body.paidOn}T09:00:00Z`);
      if (at > new Date(Date.now() + 86_400_000) || at < new Date(Date.now() - 366 * 86_400_000))
        throw new ApiError(400, 'BAD_DATE', 'Choose a date in the last year.');
      await once(
        act(
          req,
          `Recorded a ${body.category} cost of ${formatMoney(body.amount)}`,
          body.reference,
          (session) =>
            post(
              [
                {
                  key: `expense:${body.key}`,
                  type: 'operating_expense',
                  debit: 'operating_expense',
                  credit: body.paidFrom,
                  amount: body.amount,
                  reference: body.reference,
                  meta: { category: body.category },
                  at: at > new Date() ? new Date() : at,
                },
              ],
              adminOf(req).user.email,
              session,
            ),
        ),
      );
      return { ok: true as const };
    },
  });
  api.route({
    ...finance,
    method: 'post',
    path: '/v1/admin/transfers',
    summary: 'Record money moved between the M-Pesa account, the bank and the owners',
    body: transferBody,
    response: okResponse,
    handler: async ({ body }, req) => {
      await needPower(req, 'ledger');
      await once(
        act(
          req,
          `Recorded a transfer of ${formatMoney(body.amount)} from ${body.from} to ${body.to}`,
          body.reference,
          (session) =>
            post(
              [
                {
                  key: `transfer:${body.key}`,
                  type: 'transfer',
                  debit: body.to,
                  credit: body.from,
                  amount: body.amount,
                  reference: body.reference,
                },
              ],
              adminOf(req).user.email,
              session,
            ),
        ),
      );
      return { ok: true as const };
    },
  });

  // ---- Payouts ----
  const payouts = { ...common, use: requireSection('payouts') } as const;

  api.route({
    ...payouts,
    method: 'get',
    path: '/v1/admin/payouts',
    summary: 'Payouts to businesses, riders and refunded customers',
    query: pageQuery,
    response: adminPayouts,
    handler: async ({ query }) => {
      const views: Record<string, object> = {
        waiting: { status: 'waiting' },
        attention: { status: { $in: ['failed', 'unknown'] } },
        sending: { status: 'sending' },
        paid: { status: 'paid' },
        business: { payeeType: 'business' },
        rider: { payeeType: 'rider' },
        customer: { payeeType: 'customer' },
      };
      let search: object = {};
      if (query.q) {
        const people = await Account.find({
          $or: [{ name: like(query.q) }, { phone: phoneLike(query.q) }],
        }).distinct('_id');
        const [shops, riders] = await Promise.all([
          Business.find({ name: like(query.q) }).distinct('_id'),
          Rider.find({ accountId: { $in: people } }).distinct('_id'),
        ]);
        search = {
          $or: [{ payeeId: { $in: [...shops, ...riders, ...people] } }, { mpesaRef: like(query.q) }],
        };
      }
      const match: object = { ...views[query.view], ...search };
      const { skip, limit } = paging(query.page);
      const [rows, total, waiting, attention, shops, riders] = await Promise.all([
        Payout.find(match).sort({ createdAt: -1 }).skip(skip).limit(limit),
        Payout.countDocuments(match),
        tally(Payout, { status: 'waiting' }, 'net'),
        Payout.countDocuments({ status: { $in: ['failed', 'unknown'] } }),
        Business.find({ payoutHold: true }).select('name'),
        Rider.find({ payoutHold: true }).select('accountId'),
      ]);
      const who = await payeeNames([...rows, ...riders.map((r) => ({ payeeType: 'rider', payeeId: r._id }))]);
      return {
        rows: rows.map((p) => ({
          ...toPayout(p),
          payee: p.paymentId ? 'Unmatched payment, returned' : who(p.payeeId),
          payeeType: p.payeeType,
          preparedBy: p.preparedBy,
          approvedBy: p.approvedBy ?? null,
          failure: p.failure ?? null,
          attempts: p.attempts,
          simulated: p.simulated,
        })),
        total,
        page: query.page,
        pageSize: PAGE,
        waiting,
        attention,
        holds: [
          ...shops.map((b) => ({ payeeType: 'business' as const, payeeId: String(b._id), name: b.name })),
          ...riders.map((r) => ({
            payeeType: 'rider' as const,
            payeeId: String(r._id),
            name: who(r._id),
          })),
        ],
      };
    },
  });
  api.route({
    ...payouts,
    method: 'post',
    path: '/v1/admin/payouts/prepare',
    summary: 'Work out what everyone is owed. Nothing is sent.',
    body: preparePayoutsBody,
    response: preparedResponse,
    handler: async ({ body }, req) => {
      await needPower(req, 'payouts');
      const made = await prepareBatch(body.payeeType, adminOf(req).user.email);
      const amount = made.reduce((n, p) => n + p.net, 0);
      await record(req, `Prepared ${made.length} ${body.payeeType} payouts`, `${formatMoney(amount)}`);
      return { prepared: made.length, amount };
    },
  });
  api.route({
    ...payouts,
    method: 'post',
    path: '/v1/admin/payouts/approve',
    summary: 'Approve payouts and send them by M-Pesa. Each can only be sent once.',
    body: approvePayoutsBody,
    response: approvePayoutsResponse,
    handler: async ({ body }, req) => {
      await needPower(req, 'payouts');
      const { email } = adminOf(req).user;
      const results: z.input<typeof approvePayoutsResponse>['results'] = [];
      for (const payoutId of new Set(body.ids))
        try {
          const sent = await approve(deps, payoutId, email, (p, session) =>
            record(
              req,
              p.attempts > 1 ? `Sent a payout again (try ${p.attempts})` : 'Approved a payout',
              `${formatMoney(p.net)} to ${p.destination} (${p._id})`,
              session,
            ),
          );
          results.push({ id: payoutId, status: sent.status, message: sent.failure ?? null });
        } catch (err) {
          if (!(err instanceof ApiError)) throw err;
          results.push({ id: payoutId, status: 'refused', message: err.message });
        }
      return { results };
    },
  });
  api.route({
    ...payouts,
    method: 'post',
    path: '/v1/admin/payouts/:id/cancel',
    summary: 'Call off a payout that hasn’t gone. The money stays owed.',
    params: id,
    body: reasonBody,
    response: okResponse,
    handler: async ({ params, body }, req) => {
      await needPower(req, 'payouts');
      await act(req, `Cancelled a payout: ${body.reason}`, params.id, (session) =>
        cancelPayout(params.id, adminOf(req).user.email, session),
      );
      return { ok: true as const };
    },
  });
  api.route({
    ...payouts,
    method: 'post',
    path: '/v1/admin/payouts/:id/resolve',
    summary: 'Say what happened to a payout Safaricom never confirmed, from the M-Pesa statement',
    params: id,
    body: resolvePayoutBody,
    response: okResponse,
    handler: async ({ params, body }, req) => {
      await needPower(req, 'payouts');
      const payout = await Payout.findById(params.id);
      if (payout?.status !== 'unknown')
        throw new ApiError(409, 'NOT_UNKNOWN', 'Only a payout without an answer needs this.');
      await once(
        settle(
          deps,
          payout._id,
          body.outcome === 'paid'
            ? { ok: true, receipt: body.receipt }
            : { ok: false, reason: `Checked by staff: ${body.reason}` },
          adminOf(req).user.email,
        ),
      );
      await record(
        req,
        body.outcome === 'paid'
          ? `Confirmed a payout from the statement (${body.receipt})`
          : `Marked a payout as not sent: ${body.reason}`,
        `${formatMoney(payout.net)} (${payout._id})`,
      );
      return { ok: true as const };
    },
  });
  api.route({
    ...payouts,
    method: 'post',
    path: '/v1/admin/payouts/hold',
    summary: 'Pause or resume payouts to one payee',
    body: holdBody,
    response: okResponse,
    handler: async ({ body }, req) => {
      await needPower(req, 'payouts');
      await act(
        req,
        `${body.hold ? 'Held' : 'Released'} ${body.payeeType} payouts: ${body.reason}`,
        body.payeeId,
        async (session) => {
          const change = [{ _id: body.payeeId }, { $set: { payoutHold: body.hold } }, { session }] as const;
          const done =
            body.payeeType === 'business'
              ? await Business.updateOne(...change)
              : await Rider.updateOne(...change);
          if (!done.matchedCount) throw notFound('Not found.');
        },
      );
      return { ok: true as const };
    },
  });

  /** Money going back to a customer has already been decided on, so it goes at once, unless a second person
   *  must approve every payout. A send that fails stays on the Payouts page to be tried again. */
  const sendNow = async (payoutId: Types.ObjectId, email: string) => {
    const { twoPeople } = await configAt('settlements');
    if (!twoPeople) await approve(deps, payoutId, email, () => Promise.resolve());
  };

  // ---- M-Pesa reconciliation ----
  const transactions = { ...common, use: requireSection('transactions') } as const;

  api.route({
    ...transactions,
    method: 'get',
    path: '/v1/admin/transactions',
    summary: 'Every Daraja payment against its order',
    query: pageQuery,
    response: adminTransactions,
    handler: async ({ query }) => {
      const views: Record<string, object> = {
        unmatched: UNMATCHED,
        pending: { status: 'pending' },
        confirmed: { status: 'confirmed' },
        failed: { status: { $in: ['failed', 'expired'] } },
      };
      const orderIds = query.q
        ? await Order.find({ number: like(query.q) })
            .limit(50)
            .distinct('_id')
        : [];
      const match: object = {
        ...views[query.view],
        ...(query.q && {
          $and: [
            {
              $or: [
                { mpesaReceipt: like(query.q) },
                { phone: phoneLike(query.q) },
                { orderId: { $in: orderIds } },
              ],
            },
          ],
        }),
      };
      const { skip, limit } = paging(query.page);
      const today = { createdAt: { $gte: dayStart() } };
      const [rows, total, confirmedToday, pending, unmatched, failedToday] = await Promise.all([
        Payment.find(match).sort({ createdAt: -1 }).skip(skip).limit(limit),
        Payment.countDocuments(match),
        tally(Payment, { status: 'confirmed', verifiedAt: { $gte: dayStart() } }, 'amount'),
        tally(Payment, { status: 'pending' }, 'amount'),
        tally(Payment, UNMATCHED, 'amount'),
        tally(Payment, { status: { $in: ['failed', 'expired'] }, ...today }, 'amount'),
      ]);
      const orders = await Order.find({ _id: { $in: rows.flatMap((p) => p.orderId ?? []) } });
      const people = await Account.find({
        $or: [
          { _id: { $in: orders.map((o) => o.customerId) } },
          { phone: { $in: rows.flatMap((p) => p.phone ?? []) } },
        ],
      });
      return {
        rows: rows.map((p) => {
          const order = orders.find((o) => p.orderId?.equals(o._id));
          const payer =
            people.find((a) => a.phone === p.phone) ?? people.find((a) => order?.customerId.equals(a._id));
          const loose = p.status === 'confirmed' && !p.orderId && !p.riderId;
          return {
            id: String(p._id),
            receipt: p.mpesaReceipt ?? null,
            payer: [payer?.name, p.phone && formatPhone(p.phone)].filter(Boolean).join(' · ') || 'Unknown',
            amount: p.amount,
            order: order?.number ?? null,
            purpose: p.riderId
              ? ('rider_cash' as const)
              : order
                ? ('order' as const)
                : ('unmatched' as const),
            at: p.createdAt.toISOString(),
            status: p.returned ? ('returned' as const) : loose ? ('unmatched' as const) : p.status,
            simulated: p.simulated,
          };
        }),
        total,
        page: query.page,
        pageSize: PAGE,
        confirmedToday,
        pending,
        unmatched,
        failedToday,
      };
    },
  });
  api.route({
    ...transactions,
    method: 'post',
    path: '/v1/admin/transactions/:id/check',
    summary: 'Ask Safaricom about a payment now',
    params: id,
    response: z.object({ status: z.string() }),
    handler: async ({ params }, req) => {
      const payment = await Payment.findById(params.id);
      if (!payment) throw notFound('Payment not found.');
      const checked = await checkPayment(deps, payment).catch((err: unknown) => {
        deps.logger.warn({ err }, 'M-Pesa check failed');
        throw new ApiError(502, 'MPESA_UNAVAILABLE', 'Safaricom didn’t answer. Try again in a moment.');
      });
      await record(req, `Checked a payment with Safaricom: ${checked.status}`, params.id);
      return { status: checked.status };
    },
  });
  api.route({
    ...transactions,
    method: 'post',
    path: '/v1/admin/transactions/:id/match',
    summary: 'Link money that arrived by itself to its order',
    params: id,
    body: matchBody,
    response: okResponse,
    handler: async ({ params, body }, req) => {
      await needPower(req, 'ledger');
      const { order } = await act(
        req,
        'Matched an M-Pesa payment',
        `${params.id} → ${body.order}`,
        (session) => matchPayment(params.id, body.order, adminOf(req).user.email, session),
      );
      orderArrived(deps, order);
      return { ok: true as const };
    },
  });
  api.route({
    ...transactions,
    method: 'post',
    path: '/v1/admin/transactions/:id/return',
    summary: 'Send unmatched money back to the phone it came from',
    params: id,
    body: reasonBody,
    response: okResponse,
    handler: async ({ params, body }, req) => {
      await needPower(req, 'refunds');
      const { email } = adminOf(req).user;
      const payout = await act(req, `Returned an unmatched payment: ${body.reason}`, params.id, (session) =>
        returnPayment(deps, params.id, email, session),
      );
      await sendNow(payout._id, email);
      return { ok: true as const };
    },
  });

  // ---- Refunds ----
  const refunds = { ...common, use: requireSection('refunds') } as const;

  api.route({
    ...refunds,
    method: 'get',
    path: '/v1/admin/refunds',
    summary: 'Refunds to decide, and past ones',
    query: pageQuery,
    response: adminRefunds,
    handler: async ({ query }, req) => {
      const orderIds = query.q
        ? await Order.find({ number: like(query.q) })
            .limit(50)
            .distinct('_id')
        : [];
      const match: object = {
        ...(query.view !== 'all' && { status: query.view }),
        ...(query.q && { orderId: { $in: orderIds } }),
      };
      const { skip, limit } = paging(query.page);
      const [rows, total, waiting] = await Promise.all([
        Refund.find(match).sort({ createdAt: -1 }).skip(skip).limit(limit),
        Refund.countDocuments(match),
        tally(Refund, { status: 'requested' }, 'amount'),
      ]);
      const orders = await Order.find({ _id: { $in: rows.map((r) => r.orderId) } });
      const [people, shops] = await Promise.all([
        Account.find({ _id: { $in: orders.map((o) => o.customerId) } }).select('name'),
        Business.find({ _id: { $in: orders.map((o) => o.businessId) } }).select('name'),
      ]);
      return {
        rows: rows.map((r) => {
          const o = orders.find((x) => x._id.equals(r.orderId))!;
          return {
            id: String(r._id),
            customer: people.find((a) => a._id.equals(o.customerId))?.name || 'Customer',
            order: o.number,
            orderId: String(o._id),
            business: shops.find((b) => b._id.equals(o.businessId))?.name ?? '',
            amount: r.amount,
            reason: r.reason,
            kind: r.kind,
            businessView: r.businessView ?? null,
            status: r.status,
            borneBy: r.borneBy ?? null,
            at: r.createdAt.toISOString(),
          };
        }),
        total,
        page: query.page,
        pageSize: PAGE,
        waiting,
        canDecide: hasPower(adminOf(req).user.role, 'refunds'),
      };
    },
  });
  api.route({
    ...refunds,
    method: 'post',
    path: '/v1/admin/refunds/:id/decision',
    summary: 'Approve and send a refund, or decline it',
    params: id,
    body: refundDecisionBody,
    response: okResponse,
    handler: async ({ params, body }, req) => {
      await needPower(req, 'refunds');
      const { user } = adminOf(req);
      const tell = async (orderId: Types.ObjectId, title: string, text: string) => {
        const order = await Order.findById(orderId).orFail();
        await notify(
          deps,
          [order.customerId],
          { title, body: `Order ${order.number}: ${text}`, path: `/customer/track/${orderId}` },
          { to: 'customer', sms: true },
        );
      };
      if (body.decision === 'decline') {
        const refund = await act(req, `Declined a refund: ${body.note}`, params.id, async (session) => {
          const found = await Refund.findOneAndUpdate(
            // Money for goods that never arrived isn't ours to keep.
            { _id: params.id, status: 'requested', kind: 'complaint' },
            { $set: { status: 'declined', decidedBy: user._id, note: body.note } },
            { session },
          );
          if (!found) throw new ApiError(409, 'CANT_DECLINE', 'This refund can’t be declined.');
          return found;
        });
        deps.background(tell(refund.orderId, 'Refund not approved', body.note), 'Refund notice');
        return { ok: true as const };
      }
      const { payout, orderId, amount } = await act(
        req,
        `Approved a refund, paid for by ${body.borneBy === 'business' ? 'the business' : 'KIOSK'}`,
        params.id,
        async (session: ClientSession) => {
          const { refund } = await approveRefund(params.id, body, user, session);
          return {
            payout: await refundPayout(deps, refund._id, user.email, session),
            orderId: refund.orderId,
            amount: refund.amount,
          };
        },
      );
      await sendNow(payout._id, user.email);
      deps.background(
        tell(orderId, 'Refund approved', `${formatMoney(amount)} is on its way back to your M-Pesa.`),
        'Refund notice',
      );
      return { ok: true as const };
    },
  });

  // ---- Reports ----
  api.route({
    ...common,
    method: 'get',
    path: '/v1/admin/reports/:key',
    summary: 'A report as CSV or Excel. Each needs the section its data belongs to.',
    use: adminSignedIn,
    params: z.object({ key: z.enum(REPORT_KEYS) }),
    query: reportQuery,
    response: reportFile,
    handler: async ({ params, query }, req) => {
      await checkSection(req, REPORTS[params.key].section);
      const { format, ...filters } = query;
      const { from, to } = rangeOf(filters);
      if (to.getTime() - from.getTime() > 400 * 86_400_000)
        throw new ApiError(400, 'BAD_RANGE', 'Choose a period of up to a year.');
      const file = await reportFileOf(params.key, filters, format);
      await record(req, `Downloaded the ${REPORTS[params.key].label} report`, file.filename);
      return file;
    },
  });
}
