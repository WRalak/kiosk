import { sql } from 'drizzle-orm';
import { addUp, type Filter, type Model } from '../database/model';
import type { PgTable } from 'drizzle-orm/pg-core';
import { formatMoney, maskPhone } from '@kiosk/utilities';
import {
  adminFinance,
  adminLedger,
  adminPayouts,
  adminRefunds,
  adminTransactions,
  doneResponse,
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
import { z } from 'zod';
import { isDuplicate, type Tx } from '../db';
import type { Deps } from '../app';
import { ApiError, forbidden, notFound } from '../http/errors';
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
import { VIEWS } from '../services/now';
import { approveRefund } from '../services/settle';
import {
  act,
  like,
  may,
  needPower,
  PAGE,
  paging,
  phoneLike,
  record,
  twoPeople,
  withinRefundLimit,
} from './console';

/** One figure for each group, for the cards at the top of a page. */
const tally = async <T extends PgTable>(model: Model<T>, match: Filter<T>, field: 'amount' | 'net') => {
  const [row] = await model.totals<{ count: number; amount: number }>(
    { count: sql`count(*)`, amount: addUp(model.column(field)) },
    match,
  );
  return row!;
};
/** The same form sent twice. */
const once = async <T>(work: Promise<T>): Promise<T> => {
  try {
    return await work;
  } catch (err) {
    if (isDuplicate(err)) throw new ApiError(409, 'ALREADY_RECORDED', 'This has already been recorded.');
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
        ...(query.orderId && { orderId: query.orderId }),
        ...((query.from || query.to) && {
          at: { ...(query.from && { $gte: query.from }), ...(query.to && { $lt: query.to }) },
        }),
      };
      const { skip, limit } = paging(query.page);
      const [rows, total] = await Promise.all([
        LedgerEntry.find(match).sort({ at: -1, id: -1 }).skip(skip).limit(limit),
        LedgerEntry.count(match),
      ]);
      const reversed = new Set(
        (await LedgerEntry.find({ reverses: { $in: rows.map((r) => r.id) } }).select('reverses')).map((r) =>
          String(r.reverses),
        ),
      );
      return {
        rows: rows.map((r) => ({
          id: String(r.id),
          at: r.at.toISOString(),
          type: r.type,
          debit: r.debit,
          credit: r.credit,
          amount: r.amount,
          reference: r.reference,
          actor: r.actor,
          orderId: r.orderId ? String(r.orderId) : null,
          reversed: reversed.has(String(r.id)) || Boolean(r.reverses),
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
  const correction = twoPeople(
    deps,
    'reversal',
    z.object({ id: objectId, reason: z.string() }),
    async (req, { id: entryId, reason }) => {
      const entry = await LedgerEntry.findById(entryId).orFail(() => notFound('Entry not found.'));
      await act(
        req,
        `Reversed a ${entry.type} entry of ${formatMoney(entry.amount)}: ${reason}`,
        `${entry.reference} (${entryId})`,
        (session) => reverse(entry.id, reason, adminOf(req).user.email, session),
        { subject: ['ledger', entryId], reason },
      );
    },
  );
  api.route({
    ...finance,
    method: 'post',
    path: '/v1/admin/ledger/:id/reverse',
    summary: 'Correct an entry with an equal and opposite one. A second person may have to agree.',
    params: id,
    body: reasonBody,
    response: doneResponse,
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
      if (entry.reverses || (await LedgerEntry.exists({ reverses: entry.id })))
        throw new ApiError(409, 'ALREADY_REVERSED', 'That entry has already been reversed.');
      return correction(
        req,
        entry.amount > (await configAt('approvals')).correctionOver,
        { id: params.id, ...body },
        {
          title: `Reverse a ${entry.type.replaceAll('_', ' ')} entry`,
          detail: `${entry.debit} → ${entry.credit}, ${entry.reference}`,
          amount: entry.amount,
          subject: ['ledger', params.id],
          reason: body.reason,
        },
      );
    },
  });

  api.route({
    ...finance,
    method: 'post',
    path: '/v1/admin/expenses',
    kind: 'create',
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
    kind: 'create',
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
        }).distinct('id');
        const [shops, riders] = await Promise.all([
          Business.find({ name: like(query.q) }).distinct('id'),
          Rider.find({ accountId: { $in: people } }).distinct('id'),
        ]);
        search = {
          $or: [
            { payeeId: { $in: [...shops, ...riders, ...people] } },
            { mpesaRef: like(query.q) },
            { id: query.q },
          ],
        };
      }
      const match: object = { ...views[query.view], ...search };
      const { skip, limit } = paging(query.page);
      const [rows, total, waiting, attention, shops, riders] = await Promise.all([
        Payout.find(match).sort({ createdAt: -1 }).skip(skip).limit(limit),
        Payout.count(match),
        tally(Payout, { status: 'waiting' }, 'net'),
        Payout.count({ status: { $in: ['failed', 'unknown'] } }),
        Business.find({ payoutHold: true }).select('name'),
        Rider.find({ payoutHold: true }).select('accountId'),
      ]);
      const who = await payeeNames([...rows, ...riders.map((r) => ({ payeeType: 'rider', payeeId: r.id }))]);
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
          ...shops.map((b) => ({ payeeType: 'business' as const, payeeId: String(b.id), name: b.name })),
          ...riders.map((r) => ({
            payeeType: 'rider' as const,
            payeeId: String(r.id),
            name: who(r.id),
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
              `${formatMoney(p.net)} to ${p.destination} (${p.id})`,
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
      await act(
        req,
        `Cancelled a payout: ${body.reason}`,
        params.id,
        (session) => cancelPayout(params.id, adminOf(req).user.email, session),
        { subject: ['payout', params.id], reason: body.reason },
      );
      return { ok: true as const };
    },
  });
  const answerPayout = twoPeople(
    deps,
    'payout_answer',
    z.object({ id: objectId, answer: resolvePayoutBody }),
    async (req, { id: payoutId, answer }) => {
      const payout = await Payout.findById(payoutId);
      if (payout?.status !== 'unknown')
        throw new ApiError(409, 'NOT_UNKNOWN', 'Only a payout without an answer needs this.');
      await once(
        settle(
          deps,
          payout.id,
          answer.outcome === 'paid'
            ? { ok: true, receipt: answer.receipt }
            : { ok: false, reason: `Checked by staff: ${answer.reason}` },
          adminOf(req).user.email,
        ),
      );
      await record(
        req,
        answer.outcome === 'paid'
          ? `Confirmed a payout from the statement (${answer.receipt})`
          : `Marked a payout as not sent: ${answer.reason}`,
        `${formatMoney(payout.net)} (${payout.id})`,
        undefined,
        {
          subject: ['payout', payout.id],
          before: { status: 'unknown' },
          after: { status: answer.outcome },
          ...(answer.outcome === 'failed' && { reason: answer.reason }),
        },
      );
    },
  );
  api.route({
    ...payouts,
    method: 'post',
    path: '/v1/admin/payouts/:id/resolve',
    summary: 'Say what happened to a payout Safaricom never confirmed, from the M-Pesa statement',
    params: id,
    body: resolvePayoutBody,
    response: doneResponse,
    handler: async ({ params, body }, req) => {
      await needPower(req, 'payouts');
      const payout = await Payout.findById(params.id);
      if (payout?.status !== 'unknown')
        throw new ApiError(409, 'NOT_UNKNOWN', 'Only a payout without an answer needs this.');
      const said = body.outcome === 'paid' ? `Paid, receipt ${body.receipt}` : `Not sent: ${body.reason}`;
      return answerPayout(
        req,
        payout.net > (await configAt('approvals')).correctionOver,
        { id: payout.id, answer: body },
        {
          title: 'Answer for an unconfirmed payout',
          detail: said,
          amount: payout.net,
          subject: ['payout', payout.id],
          reason: said,
        },
      );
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
          const change = [{ id: body.payeeId }, { $set: { payoutHold: body.hold } }, { session }] as const;
          const done =
            body.payeeType === 'business'
              ? await Business.updateOne(...change)
              : await Rider.updateOne(...change);
          if (!done.matchedCount) throw notFound('Not found.');
        },
        {
          subject: [body.payeeType, body.payeeId],
          reason: body.reason,
          before: { payoutHold: !body.hold },
          after: { payoutHold: body.hold },
        },
      );
      return { ok: true as const };
    },
  });

  /** Money going back to a customer has already been decided on, so it goes at once, unless a second person
   *  must approve every payout. A send that fails stays on the Payouts page to be tried again. */
  const sendNow = async (payoutId: string, email: string) => {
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
        mpesa: { method: 'mpesa' },
        airtel: { method: 'airtel' },
        card: { method: 'card' },
        failed_today: VIEWS.failedPayments(),
      };
      const orderIds = query.q
        ? await Order.find({ number: like(query.q) })
            .limit(50)
            .distinct('id')
        : [];
      const match: object = {
        ...views[query.view],
        ...(query.q && {
          $and: [
            {
              $or: [
                { id: query.q },
                { checkoutRequestId: query.q },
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
        Payment.count(match),
        tally(Payment, { status: 'confirmed', verifiedAt: { $gte: dayStart() } }, 'amount'),
        tally(Payment, { status: 'pending' }, 'amount'),
        tally(Payment, UNMATCHED, 'amount'),
        tally(Payment, { status: { $in: ['failed', 'expired'] }, ...today }, 'amount'),
      ]);
      const orders = await Order.find({ id: { $in: rows.flatMap((p) => p.orderId ?? []) } });
      const people = await Account.find({
        $or: [
          { id: { $in: orders.map((o) => o.customerId) } },
          { phone: { $in: rows.flatMap((p) => p.phone ?? []) } },
        ],
      });
      return {
        rows: rows.map((p) => {
          const order = orders.find((o) => p.orderId === o.id);
          const payer =
            people.find((a) => a.phone === p.phone) ?? people.find((a) => order?.customerId === a.id);
          const loose = p.status === 'confirmed' && !p.orderId && !p.riderId;
          return {
            id: String(p.id),
            receipt: p.mpesaReceipt ?? null,
            payer: [payer?.name, p.phone && maskPhone(p.phone)].filter(Boolean).join(' · ') || 'Unknown',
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
  const large = async (amount: number) => amount > (await configAt('approvals')).refundOver;
  const loose = async (paymentId: string) => {
    const payment = await Payment.findOne({ id: paymentId, ...UNMATCHED });
    if (!payment) throw new ApiError(409, 'NOT_UNMATCHED', 'This payment has already been dealt with.');
    return payment;
  };
  const match = twoPeople(
    deps,
    'match_payment',
    z.object({ id: objectId, order: z.string() }),
    async (req, input) => {
      const { order } = await act(
        req,
        'Matched an M-Pesa payment',
        `${input.id} → ${input.order}`,
        (session) => matchPayment(input.id, input.order, adminOf(req).user.email, session),
        { subject: ['payment', input.id], after: { order: input.order } },
      );
      orderArrived(deps, order);
    },
  );
  api.route({
    ...transactions,
    method: 'post',
    path: '/v1/admin/transactions/:id/match',
    summary: 'Link money that arrived by itself to its order. A large one needs a second person.',
    params: id,
    body: matchBody,
    response: doneResponse,
    handler: async ({ params, body }, req) => {
      await needPower(req, 'ledger');
      const { amount } = await loose(params.id);
      return match(
        req,
        await large(amount),
        { id: params.id, ...body },
        {
          title: `Match a payment to order ${body.order}`,
          amount,
          subject: ['payment', params.id],
          reason: `Belongs to order ${body.order}`,
        },
      );
    },
  });
  const giveBack = twoPeople(
    deps,
    'return_payment',
    z.object({ id: objectId, reason: z.string() }),
    async (req, { id: paymentId, reason }) => {
      const { email } = adminOf(req).user;
      const payout = await act(
        req,
        `Returned an unmatched payment: ${reason}`,
        paymentId,
        (session) => returnPayment(deps, paymentId, email, session),
        { subject: ['payment', paymentId], reason },
      );
      await sendNow(payout.id, email);
    },
  );
  api.route({
    ...transactions,
    method: 'post',
    path: '/v1/admin/transactions/:id/return',
    summary: 'Send unmatched money back to the phone it came from. A large one needs a second person.',
    params: id,
    body: reasonBody,
    response: doneResponse,
    handler: async ({ params, body }, req) => {
      await needPower(req, 'refunds');
      const { amount } = await loose(params.id);
      await withinRefundLimit(req, amount);
      return giveBack(
        req,
        await large(amount),
        { id: params.id, ...body },
        {
          title: 'Return an unmatched payment',
          amount,
          subject: ['payment', params.id],
          reason: body.reason,
        },
      );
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
            .distinct('id')
        : [];
      const match: object = {
        ...(query.view !== 'all' && { status: query.view }),
        ...(query.q && { $or: [{ orderId: { $in: orderIds } }, { id: query.q }] }),
      };
      const { skip, limit } = paging(query.page);
      const [rows, total, waiting] = await Promise.all([
        Refund.find(match).sort({ createdAt: -1 }).skip(skip).limit(limit),
        Refund.count(match),
        tally(Refund, { status: 'requested' }, 'amount'),
      ]);
      const orders = await Order.find({ id: { $in: rows.map((r) => r.orderId) } });
      const [people, shops] = await Promise.all([
        Account.find({ id: { $in: orders.map((o) => o.customerId) } }).select('name'),
        Business.find({ id: { $in: orders.map((o) => o.businessId) } }).select('name'),
      ]);
      return {
        rows: rows.map((r) => {
          const o = orders.find((x) => x.id === r.orderId)!;
          return {
            id: String(r.id),
            customer: people.find((a) => a.id === o.customerId)?.name || 'Customer',
            order: o.number,
            orderId: String(o.id),
            business: shops.find((b) => b.id === o.businessId)?.name ?? '',
            amount: r.amount,
            reason: r.reason,
            byStaff: Boolean(r.askedBy),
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
        canDecide: may(req, 'refunds'),
      };
    },
  });
  const tell = async (orderId: string, title: string, text: string) => {
    const order = await Order.findById(orderId).orFail();
    await notify(
      deps,
      [order.customerId],
      { title, body: `Order ${order.number}: ${text}`, path: `/customer/track/${orderId}` },
      { to: 'customer', sms: true },
    );
  };
  const refundIt = twoPeople(
    deps,
    'refund',
    z.object({ id: objectId, choice: refundDecisionBody.options[0] }),
    async (req, { id: refundId, choice }) => {
      const { user } = adminOf(req);
      // The second person can't be the one who recommended it either.
      if (await Refund.exists({ id: refundId, askedBy: user.id }))
        throw forbidden('You recommended this refund, so someone else has to decide it.');
      const { payout, orderId, amount } = await act(
        req,
        `Approved a refund, paid for by ${choice.borneBy === 'business' ? 'the business' : 'KIOSK'}`,
        refundId,
        async (session: Tx) => {
          const { refund } = await approveRefund(refundId, choice, user, session);
          return {
            payout: await refundPayout(deps, refund.id, user.email, session),
            orderId: refund.orderId,
            amount: refund.amount,
          };
        },
        {
          subject: ['refund', refundId],
          reason: choice.reason,
          before: { status: 'requested' },
          after: { status: 'approved', borneBy: choice.borneBy, amount: choice.amount ?? 'as asked for' },
        },
      );
      await sendNow(payout.id, user.email);
      deps.background(
        tell(orderId, 'Refund approved', `${formatMoney(amount)} is on its way back to your M-Pesa.`),
        'Refund notice',
      );
    },
  );
  api.route({
    ...refunds,
    method: 'post',
    path: '/v1/admin/refunds/:id/decision',
    summary: 'Approve and send a refund, or decline it. A large one needs a second person.',
    params: id,
    body: refundDecisionBody,
    response: doneResponse,
    handler: async ({ params, body }, req) => {
      await needPower(req, 'refunds');
      const { user } = adminOf(req);
      if (await Refund.exists({ id: params.id, askedBy: user.id }))
        throw forbidden('You recommended this refund, so someone else has to decide it.');
      if (body.decision === 'decline') {
        const refund = await act(
          req,
          `Declined a refund: ${body.note}`,
          params.id,
          async (session) => {
            const found = await Refund.findOneAndUpdate(
              // Money for goods that never arrived isn't ours to keep.
              { id: params.id, status: 'requested', kind: 'complaint' },
              { $set: { status: 'declined', decidedBy: user.id, note: body.note } },
              { session },
            );
            if (!found) throw new ApiError(409, 'CANT_DECLINE', 'This refund can’t be declined.');
            return found;
          },
          {
            subject: ['refund', params.id],
            reason: body.note,
            before: { status: 'requested' },
            after: { status: 'declined' },
          },
        );
        deps.background(tell(refund.orderId, 'Refund not approved', body.note), 'Refund notice');
        return { ok: true as const };
      }
      const refund = await Refund.findById(params.id);
      if (!refund) throw notFound('Refund not found.');
      if (refund.status !== 'requested') throw new ApiError(409, 'ALREADY_DECIDED', 'Already decided.');
      const amount = body.amount ?? refund.amount;
      if (amount > refund.amount) throw new ApiError(400, 'TOO_MUCH', 'That is more than was asked for.');
      await withinRefundLimit(req, amount);
      const order = await Order.findById(refund.orderId).orFail();
      return refundIt(
        req,
        await large(amount),
        { id: params.id, choice: body },
        {
          title: `Refund for order ${order.number}`,
          detail: `Paid for by ${body.borneBy === 'business' ? 'the business' : 'KIOSK'}. ${refund.reason}`,
          amount,
          subject: ['refund', params.id],
          reason: body.reason,
        },
      );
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
      await needPower(req, 'exports');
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
