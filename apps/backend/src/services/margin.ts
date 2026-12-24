import {
  deliveryEconomics,
  MARGIN_KEYS,
  marginTable,
  riderPay,
  subsidyCovers,
  type DeliveryEconomics,
  type MarginConfigs,
  type MarginRow,
  formatMoney,
  localTime,
} from '@kiosk/utilities';
import { CONFIG, type ConfigKey, type ConfigOf } from '@kiosk/validation';
import type { ClientSession, Types } from 'mongoose';
import { ApiError } from '../http/errors';
import { Counter, Zone } from '../models/commerce';
import type { JobDoc } from '../models/delivery';
import { Order, type OrderDoc } from '../models/marketplace';
import { configAt } from './config';
import { ownKey } from '../country';
import { post } from './ledger';

/** Marks on an order that explain its delivery economics. They are not problems to solve. */
export const MARGIN_FLAGS = ['rider_pay_over_fee', 'delivery_subsidised'];

export async function marginConfigs(at = new Date()): Promise<MarginConfigs> {
  const [delivery, pay, costs, deliveryMargin] = await Promise.all([
    configAt('delivery', at),
    configAt('riderPay', at),
    configAt('costs', at),
    configAt('deliveryMargin', at),
  ]);
  return { delivery, riderPay: pay, costs, deliveryMargin };
}
export const zoneFees = async () =>
  (await Zone.find()).map((z) => ({ estate: z.estate, fee: z.deliveryFee }));

type Subsidy = ConfigOf<'deliveryMargin'>['subsidy'];
/** The budget's own counter for a day or month there: what is promised to open orders plus what was used. */
const budgetKey = (period: Subsidy['period'], at = new Date()) =>
  ownKey(
    `subsidy:${localTime(at)
      .toISOString()
      .slice(0, period === 'day' ? 10 : 7)}`,
  );
export const subsidyUsed = async (period: Subsidy['period']) =>
  (await Counter.findById(budgetKey(period)))?.value ?? 0;

const refused = () =>
  new ApiError(409, 'DELIVERY_NOT_COVERED', 'KIOSK can’t deliver this order to that address right now.');

/** Works out what KIOSK makes on a delivery before the order is accepted. Refuses a loss no budget covers. */
export async function assessDelivery(trip: {
  fee: number;
  km: number;
  items: number;
  estate: string;
  mpesa: boolean;
  at: Date;
  /** Review orders are never real money, so they need no budget. */
  review: boolean;
}): Promise<{ economics: DeliveryEconomics & { minimumMargin: number }; subsidy: number; flags: string[] }> {
  const configs = await marginConfigs();
  const { deliveryMargin: rules } = configs;
  const pay = riderPay(configs.riderPay, { drops: [trip], at: trip.at }).total;
  const economics = {
    ...deliveryEconomics(configs, { ...trip, riderPay: pay }),
    minimumMargin: rules.minimumMargin,
  };
  if (trip.review) return { economics, subsidy: 0, flags: [] };
  const { shortfall: subsidy } = economics;
  if (subsidy) {
    if (!subsidyCovers(rules, await subsidyUsed(rules.subsidy.period), subsidy)) throw refused();
  }
  return {
    economics,
    subsidy,
    flags: [...(pay > trip.fee ? ['rider_pay_over_fee'] : []), ...(subsidy ? ['delivery_subsidised'] : [])],
  };
}

/** Makes sure the budget's counter exists. Run before the transaction: two orders may try to create it. */
export async function openBudget(): Promise<{ key: string; budget: number }> {
  const { subsidy } = await configAt('deliveryMargin');
  const key = budgetKey(subsidy.period);
  await Counter.updateOne({ _id: key }, { $setOnInsert: { value: 0 } }, { upsert: true }).catch(
    (err: { code?: number }) => {
      if (err.code !== 11000) throw err;
    },
  );
  return { key, budget: subsidy.on ? subsidy.budget : 0 };
}

/** Sets part of the budget aside for one order, so orders placed together can't overspend it. */
export async function reserveSubsidy(
  { key, budget }: { key: string; budget: number },
  amount: number,
  session: ClientSession,
): Promise<void> {
  const reserved = await Counter.updateOne(
    { _id: key, value: { $lte: budget - amount } },
    { $inc: { value: amount } },
    { session },
  );
  if (!reserved.modifiedCount) throw refused();
}

/** Fixes what one order used and gives the rest back to the budget it came from. */
export async function closeSubsidy(order: OrderDoc, used: number, session: ClientSession): Promise<void> {
  const { subsidy } = order;
  if (!subsidy || subsidy.used != null) return;
  await Order.updateOne({ _id: order._id }, { $set: { 'subsidy.used': used } }, { session });
  if (subsidy.reserved > used)
    await Counter.updateOne(
      { _id: subsidy.budget },
      { $inc: { value: used - subsidy.reserved } },
      { session },
    );
}

/**
 * When a trip ends, books the part of its loss that KIOSK agreed to cover as a promotional cost, apart from
 * ordinary rider pay. Orders that shared a trip cost less, so they usually need less than was set aside.
 * Anything past what was set aside stays in the delivery margin, where it can be seen.
 */
export async function bookSubsidies(job: JobDoc, deliveryPay: number, session: ClientSession): Promise<void> {
  const ids = job.drops.filter((d) => d.status === 'delivered').map((d) => d.orderId as Types.ObjectId);
  const orders = await Order.find({ _id: { $in: ids } }).session(session);
  let left = orders.reduce(
    (n, o) =>
      n +
      (o.economics?.minimumMargin ?? 0) +
      (o.economics?.processing ?? 0) +
      (o.economics?.operating ?? 0) -
      o.deliveryFee,
    deliveryPay,
  );
  for (const order of orders) {
    if (!order.subsidy) continue;
    const used = Math.max(0, Math.min(order.subsidy.reserved, left));
    left -= used;
    await closeSubsidy(order, used, session);
    await post(
      [
        {
          key: `subsidy:${order._id}`,
          type: 'delivery_subsidy',
          debit: 'delivery_subsidy_cost',
          credit: 'rider_cost',
          amount: used,
          orderId: order._id,
          businessId: order.businessId,
          reference: order.number,
          simulated: order.review,
          meta: { jobId: job._id, reserved: order.subsidy.reserved, budget: order.subsidy.budget },
        },
      ],
      'system:jobs',
      session,
    );
  }
}

/** The deliveries that would lose money if this change were made. Bad values are left for `saveConfig` to refuse. */
export async function losingRows(key: ConfigKey, value: unknown, at: Date): Promise<string[]> {
  if (!(MARGIN_KEYS as readonly string[]).includes(key)) return [];
  const parsed = CONFIG[key].safeParse(value);
  if (!parsed.success) return [];
  const [configs, zones] = await Promise.all([marginConfigs(at), zoneFees()]);
  return marginTable({ ...configs, [key]: parsed.data }, zones)
    .filter((r) => r.margin < 0)
    .map((r) => `${r.label} (${formatMoney(r.margin)})`);
}

/** What deliveries earn at today's prices, for the console. */
export async function marginNow() {
  const [configs, zones] = await Promise.all([marginConfigs(), zoneFees()]);
  const { subsidy } = configs.deliveryMargin;
  const used = await subsidyUsed(subsidy.period);
  const rows: MarginRow[] = marginTable(configs, zones);
  return {
    zones,
    rows,
    refused: rows
      .filter((r) => !subsidyCovers(configs.deliveryMargin, used, r.shortfall))
      .map((r) => r.label),
    subsidy: { ...subsidy, used },
  };
}
