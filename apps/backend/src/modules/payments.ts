import {
  normalisePhone,
  objectId,
  okResponse,
  paymentStatusResponse,
  simulateBody,
  startPaymentBody,
} from '@kiosk/validation';
import type { Request } from 'express';
import { z } from 'zod';
import type { Deps } from '../app';
import { ApiError, notFound } from '../http/errors';
import type { Api } from '../http/route';
import { auth, guards } from '../middleware/auth';
import { Order } from '../models/marketplace';
import { COUNTRY_CODES, here, type PaymentProvider } from '@kiosk/shared-types';
import { inCountry } from '../country';
import { gatewayFor, isProvider, Paystack } from '../services/gateways';
import { safeEqual } from '../services/crypto';
import { handleResult, markStuck } from '../services/payouts';
import {
  handleCallback,
  handleHook,
  paymentStatus,
  payWithCash,
  simulateOutcome,
  startPayment,
} from '../services/payments';

/** Where each provider puts the payment's name: Airtel `transaction.id`, Paystack `data.reference`, MTN `referenceId`. */
const hookReference = (body: unknown): string | null => {
  const found = z
    .object({
      transaction: z.object({ id: z.string().max(100) }).optional(),
      data: z.object({ reference: z.string().max(100) }).optional(),
      referenceId: z.string().max(100).optional(),
    })
    .safeParse(body);
  return found.success
    ? (found.data.transaction?.id ?? found.data.data?.reference ?? found.data.referenceId ?? null)
    : null;
};

export function paymentRoutes(api: Api, deps: Deps): void {
  const { requireRole } = guards(deps);
  const common = { tag: 'Payments', security: 'session', use: requireRole('customer') } as const;
  const params = z.object({ orderId: objectId });
  const own = async (orderId: string, req: Request) => {
    const order = await Order.findOne({ _id: orderId, customerId: auth(req).account._id });
    if (!order) throw notFound('Order not found.');
    return order;
  };

  api.route({
    ...common,
    method: 'post',
    path: '/v1/payments/start',
    summary:
      'Ask for an order’s money: a prompt on a phone, or a payment page. The amount comes from the order.',
    body: startPaymentBody,
    response: paymentStatusResponse,
    handler: async ({ body }, req) => {
      const { account } = auth(req);
      const order = await own(body.orderId, req);
      const phone = body.phone ? normalisePhone(body.phone) : account.phone;
      if (!phone) throw new ApiError(400, 'BAD_PHONE', `${here().phone.hint}.`);
      await startPayment(deps, account, order._id, phone, body.method);
      return paymentStatus(deps, order);
    },
  });

  api.route({
    ...common,
    method: 'get',
    path: '/v1/payments/:orderId/status',
    summary: 'Where the payment is. Only the provider’s own confirmation makes it "paid".',
    params,
    response: paymentStatusResponse,
    handler: async ({ params: p }, req) => paymentStatus(deps, await own(p.orderId, req)),
  });

  api.route({
    ...common,
    method: 'post',
    path: '/v1/payments/:orderId/cash',
    summary: 'Pay with cash instead',
    params,
    response: paymentStatusResponse,
    handler: async ({ params: p }, req) => {
      const order = await own(p.orderId, req);
      await payWithCash(deps, auth(req).account, order._id);
      return paymentStatus(deps, order);
    },
  });

  api.route({
    ...common,
    method: 'post',
    path: '/v1/payments/:orderId/simulate',
    summary: 'Choose the outcome of a simulated payment. Real payments refuse it.',
    params,
    body: simulateBody,
    response: paymentStatusResponse,
    handler: async ({ params: p, body }, req) => {
      const order = await own(p.orderId, req);
      await simulateOutcome(deps, { orderId: order._id }, body.outcome);
      return paymentStatus(deps, order);
    },
  });

  api.route({
    method: 'post',
    path: '/v1/payments/mpesa/callback/:secret',
    summary: 'Daraja calls this. It is acknowledged at once, then checked with STK Query.',
    tag: 'Payments',
    security: 'public',
    params: z.object({ secret: z.string() }),
    body: z.unknown(),
    response: z.object({ ResultCode: z.literal(0), ResultDesc: z.string() }),
    handler: async ({ params: p, body }) => {
      const secret = deps.env.MPESA_CALLBACK_SECRET;
      if (!secret || !safeEqual(p.secret, secret)) throw notFound();
      deps.background(handleCallback(deps, body), 'M-Pesa callback');
      return { ResultCode: 0 as const, ResultDesc: 'Accepted' };
    },
  });

  api.route({
    method: 'post',
    path: '/v1/payments/hooks/:provider/:country/:secret',
    summary: 'Airtel, MTN and Paystack call this. It is acknowledged at once, then checked with them.',
    tag: 'Payments',
    security: 'public',
    params: z.object({ provider: z.string(), country: z.enum(COUNTRY_CODES), secret: z.string() }),
    body: z.unknown(),
    response: okResponse,
    handler: async ({ params: p, body }, req) => {
      const secret = deps.env.MPESA_CALLBACK_SECRET;
      if (!secret || !safeEqual(p.secret, secret) || !isProvider(p.provider)) throw notFound();
      const gateway = await inCountry(p.country, async () => gatewayFor(deps, p.provider as PaymentProvider));
      if (!gateway) throw notFound();
      if (gateway instanceof Paystack) {
        const { raw } = req as Request & { raw?: Buffer };
        if (!raw || !gateway.signed(raw, req.get('x-paystack-signature') ?? '')) throw notFound();
      }
      const reference = hookReference(body);
      if (reference) deps.background(handleHook(deps, p.provider, reference), 'Payment message');
      return { ok: true as const };
    },
  });

  const daraja = {
    method: 'post',
    tag: 'Payments',
    security: 'public',
    params: z.object({ secret: z.string() }),
    body: z.unknown(),
    response: z.object({ ResultCode: z.literal(0), ResultDesc: z.string() }),
  } as const;
  const accepted = { ResultCode: 0 as const, ResultDesc: 'Accepted' };
  const fromSafaricom = (sent: string) => {
    const secret = deps.env.MPESA_CALLBACK_SECRET;
    if (!secret || !safeEqual(sent, secret)) throw notFound();
  };
  api.route({
    ...daraja,
    path: '/v1/payments/mpesa/result/:secret',
    summary: 'Daraja reports what happened to a payout here',
    handler: async ({ params: p, body }) => {
      fromSafaricom(p.secret);
      deps.background(handleResult(deps, body), 'M-Pesa payout result');
      return accepted;
    },
  });
  api.route({
    ...daraja,
    path: '/v1/payments/mpesa/timeout/:secret',
    summary: 'Daraja says a payout waited too long in its queue. A person checks it.',
    handler: async ({ params: p }) => {
      fromSafaricom(p.secret);
      deps.background(markStuck(), 'M-Pesa payout timeout');
      return accepted;
    },
  });
}
